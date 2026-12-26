import type {
  ClientToServerMessage,
  MpBeamSpawn,
  MpEnemyBulletSpawn,
  MpPlayerShot,
  MpRoomSnapshot,
  MpSpecialHazardSpawn,
  MpTickPayload,
  ServerToClientMessage,
} from './multiplayerTypes';
import { CloudCoopClient } from './cloudCoopClient';
import type { PlayerSpecialId } from './missions';
import type { ShipId } from './types';

export type MpTransportMode = 'ws' | 'cloud';

export type MpConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'unavailable';

const CUSTOM_SERVER_KEY = 'galaxy_overdrive_mp_server_url';

export function normalizeMpServerUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let candidate = trimmed;
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(candidate)) {
    const isLocal =
      candidate.startsWith('localhost') ||
      candidate.startsWith('127.0.0.1') ||
      candidate.startsWith('[::1]');
    candidate = `${isLocal ? 'ws' : 'wss'}://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  if (parsed.username || parsed.password) return null;
  if (parsed.protocol === 'https:') parsed.protocol = 'wss:';
  else if (parsed.protocol === 'http:') parsed.protocol = 'ws:';
  else if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') return null;

  // Avoid accidentally downgrading an https page to insecure ws:// unless pointing at localhost
  const isLocalHost =
    parsed.hostname === 'localhost' ||
    parsed.hostname === '127.0.0.1' ||
    parsed.hostname === '[::1]';
  if (
    typeof window !== 'undefined' &&
    window.location.protocol === 'https:' &&
    parsed.protocol === 'ws:' &&
    !isLocalHost
  ) {
    parsed.protocol = 'wss:';
  }

  if (!parsed.pathname || parsed.pathname === '/') {
    parsed.pathname = '/ws';
  }

  return parsed.toString();
}

export function getSavedCustomServerUrl(): string {
  try {
    return window.localStorage.getItem(CUSTOM_SERVER_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveCustomServerUrl(raw: string): string {
  const trimmed = raw.trim();
  try {
    if (!trimmed) {
      window.localStorage.removeItem(CUSTOM_SERVER_KEY);
      return '';
    }
    const normalized = normalizeMpServerUrl(trimmed);
    if (!normalized) return '';
    window.localStorage.setItem(CUSTOM_SERVER_KEY, normalized);
    return normalized;
  } catch {
    return '';
  }
}

export function getConfiguredEnvServerUrl(): string {
  const raw = typeof import.meta.env.VITE_MP_SERVER_URL === 'string'
    ? import.meta.env.VITE_MP_SERVER_URL
    : '';
  return normalizeMpServerUrl(raw) ?? '';
}

export function getActiveMpServerUrl(): string {
  const custom = normalizeMpServerUrl(getSavedCustomServerUrl());
  if (custom) return custom;
  const envUrl = getConfiguredEnvServerUrl();
  if (envUrl) return envUrl;
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export function isUsingCustomOrEnvServer(): boolean {
  return Boolean(normalizeMpServerUrl(getSavedCustomServerUrl()) || getConfiguredEnvServerUrl());
}

export interface MultiplayerClientHandlers {
  onConnectionChange?: (status: MpConnectionStatus) => void;
  onModeChange?: (mode: MpTransportMode) => void;
  onWelcome?: (playerId: string, room: MpRoomSnapshot) => void;
  onState?: (room: MpRoomSnapshot) => void;
  onTick?: (payload: MpTickPayload) => void;
  onError?: (message: string) => void;
  onBanner?: (title: string, subtitle: string, color: string) => void;
  onEnemyBullets?: (bullets: MpEnemyBulletSpawn[]) => void;
  onBossBeams?: (beams: MpBeamSpawn[]) => void;
  onSpecialHazards?: (hazards: MpSpecialHazardSpawn[]) => void;
  onEnemyDestroyed?: (evt: Extract<ServerToClientMessage, { type: 'room:enemy_destroyed' }>) => void;
  onSpecialFx?: (evt: Extract<ServerToClientMessage, { type: 'room:special_fx' }>) => void;
  onRevived?: (evt: Extract<ServerToClientMessage, { type: 'room:revived' }>) => void;
  onRemoteShots?: (playerId: string, shots: MpPlayerShot[]) => void;
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private cloud = new CloudCoopClient();
  private mode: MpTransportMode = 'ws';
  private handlers: MultiplayerClientHandlers = {};
  private status: MpConnectionStatus = 'disconnected';
  private manualClose = false;
  private hasEverConnected = false;
  private reconnectAttempts = 0;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private pendingQueue: ClientToServerMessage[] = [];
  private connectPromise: Promise<void> | null = null;
  private connectResolve: (() => void) | null = null;
  private connectReject: ((err: Error) => void) | null = null;
  private customServerUrl: string | null = null;
  private probePromise: Promise<boolean> | null = null;

  public setHandlers(handlers: MultiplayerClientHandlers): void {
    this.handlers = handlers;
    this.cloud.setHandlers(handlers);
  }

  public getStatus(): MpConnectionStatus {
    return this.mode === 'cloud' ? this.cloud.getStatus() : this.status;
  }

  public getMode(): MpTransportMode {
    return this.mode;
  }

  private setMode(next: MpTransportMode): void {
    if (this.mode === next) return;
    this.mode = next;
    this.handlers.onModeChange?.(next);
  }

  public useCloudMode(): void {
    this.disconnect();
    this.setMode('cloud');
    this.setStatus('disconnected');
  }

  public setCustomServerUrl(raw: string): string {
    const normalized = raw.trim() ? normalizeMpServerUrl(raw) : '';
    if (raw.trim() && !normalized) {
      throw new Error('Enter a valid WebSocket URL (for example: wss://your-server.onrender.com/ws).');
    }
    this.customServerUrl = normalized || null;
    this.hasEverConnected = false;
    this.reconnectAttempts = 0;
    this.probePromise = null;
    this.disconnect();
    if (normalized) {
      this.setMode('ws');
    }
    return normalized || '';
  }

  private setStatus(next: MpConnectionStatus): void {
    if (this.status === next) return;
    this.status = next;
    this.handlers.onConnectionChange?.(next);
  }

  private getWsUrl(): string {
    if (this.customServerUrl) return this.customServerUrl;
    return getActiveMpServerUrl();
  }

  private isSameOriginTarget(wsUrl: string): boolean {
    try {
      const target = new URL(wsUrl);
      return target.host === window.location.host;
    } catch {
      return true;
    }
  }

  /**
   * Checks whether a same-origin backend with /api/health exists before opening
   * a WebSocket so static hosts like Vercel never spam 404 handshake errors.
   */
  public async probeServer(force = false): Promise<boolean> {
    const wsUrl = this.getWsUrl();
    if (!this.isSameOriginTarget(wsUrl)) {
      this.setMode('ws');
      if (this.status === 'unavailable') this.setStatus('disconnected');
      return true;
    }
    if (this.probePromise && !force) return this.probePromise;

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 3000);

    this.probePromise = (async () => {
      try {
        const res = await fetch('/api/health', {
          method: 'GET',
          cache: 'no-store',
          signal: controller.signal,
        });
        window.clearTimeout(timer);
        if (!res.ok) {
          this.setMode('cloud');
          this.setStatus('disconnected');
          return false;
        }
        const ct = res.headers.get('content-type') ?? '';
        if (!ct.includes('application/json')) {
          this.setMode('cloud');
          this.setStatus('disconnected');
          return false;
        }
        const data = (await res.json()) as { ok?: unknown };
        if (data?.ok === true) {
          this.setMode('ws');
          if (this.status === 'unavailable') this.setStatus('disconnected');
          return true;
        }
        this.setMode('cloud');
        this.setStatus('disconnected');
        return false;
      } catch {
        window.clearTimeout(timer);
        this.setMode('cloud');
        this.setStatus('disconnected');
        return false;
      }
    })();

    const ok = await this.probePromise;
    if (!ok) {
      this.probePromise = null;
    }
    return ok;
  }

  public async connect(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }
    if (this.connectPromise && this.ws && this.ws.readyState === WebSocket.CONNECTING) {
      return this.connectPromise;
    }

    const wsUrl = this.getWsUrl();
    const sameOrigin = this.isSameOriginTarget(wsUrl);

    if (sameOrigin && !this.hasEverConnected) {
      const available = await this.probeServer();
      if (!available) {
        const err = new Error(
          'Live multiplayer server is not running on this host. Connect to a WebSocket server URL below or play on a Node.js host.'
        );
        this.setStatus('unavailable');
        throw err;
      }
    }

    this.manualClose = false;
    this.clearTimers();
    this.setStatus(this.reconnectAttempts > 0 ? 'reconnecting' : 'connecting');

    this.connectPromise = new Promise<void>((resolve, reject) => {
      this.connectResolve = resolve;
      this.connectReject = reject;

      let ws: WebSocket;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        const err = new Error('Unable to open connection to the multiplayer server URL.');
        this.connectPromise = null;
        this.connectResolve = null;
        this.connectReject = null;
        this.setStatus('unavailable');
        reject(err);
        return;
      }

      this.ws = ws;
      let opened = false;

      // Allow extra time for remote free-tier hosts (e.g., Render) to wake up.
      const timeoutMs = sameOrigin ? 6500 : 12000;
      const timeoutId = window.setTimeout(() => {
        if (ws.readyState === WebSocket.CONNECTING) {
          ws.close();
          if (this.connectReject) {
            const rej = this.connectReject;
            this.connectPromise = null;
            this.connectResolve = null;
            this.connectReject = null;
            rej(new Error('Multiplayer server connection timed out. Check the server URL and try again.'));
          }
        }
      }, timeoutMs);

      ws.onopen = () => {
        opened = true;
        this.hasEverConnected = true;
        window.clearTimeout(timeoutId);
        this.reconnectAttempts = 0;
        this.setStatus('connected');
        this.startHeartbeat();
        while (this.pendingQueue.length > 0 && ws.readyState === WebSocket.OPEN) {
          const item = this.pendingQueue.shift();
          if (item) ws.send(JSON.stringify(item));
        }
        if (this.connectResolve) {
          const res = this.connectResolve;
          this.connectPromise = null;
          this.connectResolve = null;
          this.connectReject = null;
          res();
        }
      };

      ws.onmessage = (event) => {
        if (typeof event.data !== 'string') return;
        let msg: ServerToClientMessage;
        try {
          msg = JSON.parse(event.data) as ServerToClientMessage;
        } catch {
          return;
        }
        this.dispatchMessage(msg);
      };

      ws.onerror = () => {
        window.clearTimeout(timeoutId);
        if (this.connectReject) {
          const rej = this.connectReject;
          this.connectPromise = null;
          this.connectResolve = null;
          this.connectReject = null;
          rej(
            new Error(
              sameOrigin
                ? 'Could not reach the multiplayer WebSocket server on this host.'
                : `Could not reach multiplayer server at ${wsUrl}. Verify it is running and supports WSS.`
            )
          );
        }
      };

      ws.onclose = () => {
        window.clearTimeout(timeoutId);
        this.stopHeartbeat();
        this.ws = null;
        if (this.connectReject) {
          const rej = this.connectReject;
          this.connectPromise = null;
          this.connectResolve = null;
          this.connectReject = null;
          rej(new Error('Connection to multiplayer server closed.'));
        }
        if (this.manualClose) {
          this.setStatus('disconnected');
          return;
        }
        // Only auto-reconnect after a real connection succeeded so 404 hosts never spam retries.
        if (!opened && !this.hasEverConnected) {
          this.setStatus('unavailable');
          return;
        }
        if (this.reconnectAttempts < 5) {
          this.reconnectAttempts += 1;
          this.setStatus('reconnecting');
          const delay = Math.min(4000, 500 * Math.pow(1.6, this.reconnectAttempts - 1));
          this.reconnectTimer = window.setTimeout(() => {
            this.connect().catch(() => {
              // handled by status update
            });
          }, delay);
        } else {
          this.setStatus('disconnected');
          this.handlers.onError?.('Lost connection to the multiplayer server.');
        }
      };
    });

    return this.connectPromise;
  }

  private dispatchMessage(msg: ServerToClientMessage): void {
    switch (msg.type) {
      case 'room:welcome':
        this.handlers.onWelcome?.(msg.playerId, msg.room);
        break;
      case 'room:state':
        this.handlers.onState?.(msg.room);
        break;
      case 'room:tick':
        this.handlers.onTick?.(msg.payload);
        break;
      case 'room:error':
        this.handlers.onError?.(msg.message);
        break;
      case 'room:banner':
        this.handlers.onBanner?.(msg.title, msg.subtitle, msg.color);
        break;
      case 'room:enemy_bullets':
        this.handlers.onEnemyBullets?.(msg.bullets);
        break;
      case 'room:boss_beams':
        this.handlers.onBossBeams?.(msg.beams);
        break;
      case 'room:special_hazards':
        this.handlers.onSpecialHazards?.(msg.hazards);
        break;
      case 'room:enemy_destroyed':
        this.handlers.onEnemyDestroyed?.(msg);
        break;
      case 'room:special_fx':
        this.handlers.onSpecialFx?.(msg);
        break;
      case 'room:revived':
        this.handlers.onRevived?.(msg);
        break;
      case 'player:shots':
        this.handlers.onRemoteShots?.(msg.playerId, msg.shots);
        break;
      case 'pong':
        break;
    }
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.pingTimer = window.setInterval(() => {
      this.sendRaw({ type: 'ping', ts: Date.now() });
    }, 15000);
  }

  private stopHeartbeat(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private clearTimers(): void {
    this.stopHeartbeat();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private sendRaw(msg: ClientToServerMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  private sendReliable(msg: ClientToServerMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    } else {
      if (this.pendingQueue.length < 16) {
        this.pendingQueue.push(msg);
      }
      this.connect().catch((err: unknown) => {
        const text = err instanceof Error ? err.message : 'Unable to connect to multiplayer server.';
        this.handlers.onError?.(text);
      });
    }
  }

  public disconnect(): void {
    this.manualClose = true;
    this.pendingQueue = [];
    this.clearTimers();
    this.cloud.leaveRoom();
    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ type: 'room:leave' }));
        }
        this.ws.close();
      } catch {
        // ignore close errors
      }
      this.ws = null;
    }
    this.setStatus('disconnected');
  }

  public async createRoom(name: string, shipId: ShipId, maxHp: number, maxShield: number): Promise<void> {
    if (this.mode === 'ws') {
      const wsUrl = this.getWsUrl();
      if (this.isSameOriginTarget(wsUrl) && !this.hasEverConnected) {
        const hasWs = await this.probeServer();
        if (!hasWs) {
          this.setMode('cloud');
        }
      }
    }
    if (this.mode === 'cloud') {
      await this.cloud.createRoom(name, shipId, maxHp, maxShield);
      return;
    }
    await this.connect();
    this.sendRaw({ type: 'room:create', name, shipId, maxHp, maxShield });
  }

  public async joinRoom(
    code: string,
    name: string,
    shipId: ShipId,
    maxHp: number,
    maxShield: number
  ): Promise<void> {
    if (this.mode === 'ws') {
      const wsUrl = this.getWsUrl();
      if (this.isSameOriginTarget(wsUrl) && !this.hasEverConnected) {
        const hasWs = await this.probeServer();
        if (!hasWs) {
          this.setMode('cloud');
        }
      }
    }
    if (this.mode === 'cloud') {
      await this.cloud.joinRoom(code, name, shipId, maxHp, maxShield);
      return;
    }
    await this.connect();
    this.sendRaw({ type: 'room:join', code, name, shipId, maxHp, maxShield });
  }

  public leaveRoom(): void {
    if (this.mode === 'cloud' || this.cloud.isActive()) {
      this.cloud.leaveRoom();
      return;
    }
    this.sendRaw({ type: 'room:leave' });
  }

  public updateLoadout(shipId: ShipId, maxHp: number, maxShield: number, name?: string): void {
    if (this.mode === 'cloud' || this.cloud.isActive()) {
      this.cloud.updateLoadout(shipId, maxHp, maxShield, name);
      return;
    }
    this.sendReliable({ type: 'room:update_loadout', name, shipId, maxHp, maxShield });
  }

  public toggleReady(ready: boolean): void {
    if (this.mode === 'cloud' || this.cloud.isActive()) {
      this.cloud.toggleReady(ready);
      return;
    }
    this.sendReliable({ type: 'room:toggle_ready', ready });
  }

  public startMatch(): void {
    if (this.mode === 'cloud' || this.cloud.isActive()) {
      this.cloud.startMatch();
      return;
    }
    this.sendReliable({ type: 'room:start' });
  }

  public setNextWaveReady(ready: boolean): void {
    if (this.mode === 'cloud' || this.cloud.isActive()) {
      this.cloud.setNextWaveReady(ready);
      return;
    }
    this.sendReliable({ type: 'room:next_wave_ready', ready });
  }

  public forceNextWave(): void {
    if (this.mode === 'cloud' || this.cloud.isActive()) {
      this.cloud.forceNextWave();
      return;
    }
    this.sendReliable({ type: 'room:force_next_wave' });
  }

  public rematch(): void {
    if (this.mode === 'cloud' || this.cloud.isActive()) {
      this.cloud.rematch();
      return;
    }
    this.sendReliable({ type: 'room:rematch' });
  }

  public sendPlayerState(state: {
    x: number;
    y: number;
    tilt: number;
    dashing: boolean;
    hp: number;
    maxHp: number;
    shield: number;
    maxShield: number;
    alive: boolean;
    score: number;
  }): void {
    if (this.mode === 'cloud' || this.cloud.isActive()) {
      this.cloud.sendPlayerState(state);
      return;
    }
    this.sendRaw({ type: 'player:state', ...state });
  }

  public sendPlayerFire(shots: MpPlayerShot[]): void {
    if (shots.length === 0) return;
    if (this.mode === 'cloud' || this.cloud.isActive()) {
      this.cloud.sendPlayerFire(shots);
      return;
    }
    this.sendRaw({ type: 'player:fire', shots: shots.slice(0, 12) });
  }

  public sendPlayerSpecial(
    specialId: PlayerSpecialId,
    name: string,
    color: string,
    x: number,
    y: number
  ): void {
    if (this.mode === 'cloud' || this.cloud.isActive()) {
      this.cloud.sendPlayerSpecial(specialId, name, color, x, y);
      return;
    }
    this.sendRaw({ type: 'player:special', specialId, name, color, x, y });
  }

  public sendRevivePulse(targetId: string, delta: number): void {
    if (this.mode === 'cloud' || this.cloud.isActive()) {
      this.cloud.sendRevivePulse(targetId, delta);
      return;
    }
    this.sendRaw({ type: 'player:revive_pulse', targetId, delta });
  }

  public sendEnemyHit(enemyId: number, damage: number): void {
    if (this.mode === 'cloud' || this.cloud.isActive()) {
      this.cloud.sendEnemyHit(enemyId, damage);
      return;
    }
    this.sendRaw({ type: 'enemy:hit', enemyId, damage });
  }
}
