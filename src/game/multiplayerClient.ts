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
import type { PlayerSpecialId } from './missions';
import type { ShipId } from './types';

export type MpConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export interface MultiplayerClientHandlers {
  onConnectionChange?: (status: MpConnectionStatus) => void;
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
  private handlers: MultiplayerClientHandlers = {};
  private status: MpConnectionStatus = 'disconnected';
  private manualClose = false;
  private reconnectAttempts = 0;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private pendingQueue: ClientToServerMessage[] = [];
  private connectPromise: Promise<void> | null = null;
  private connectResolve: (() => void) | null = null;
  private connectReject: ((err: Error) => void) | null = null;

  public setHandlers(handlers: MultiplayerClientHandlers): void {
    this.handlers = handlers;
  }

  public getStatus(): MpConnectionStatus {
    return this.status;
  }

  private setStatus(next: MpConnectionStatus): void {
    if (this.status === next) return;
    this.status = next;
    this.handlers.onConnectionChange?.(next);
  }

  private getWsUrl(): string {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }

  public connect(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }
    if (this.connectPromise && this.ws && this.ws.readyState === WebSocket.CONNECTING) {
      return this.connectPromise;
    }

    this.manualClose = false;
    this.clearTimers();
    this.setStatus(this.reconnectAttempts > 0 ? 'reconnecting' : 'connecting');

    this.connectPromise = new Promise<void>((resolve, reject) => {
      this.connectResolve = resolve;
      this.connectReject = reject;

      let ws: WebSocket;
      try {
        ws = new WebSocket(this.getWsUrl());
      } catch {
        const err = new Error('Unable to connect to the multiplayer server.');
        this.connectPromise = null;
        this.connectResolve = null;
        this.connectReject = null;
        this.setStatus('disconnected');
        reject(err);
        return;
      }

      this.ws = ws;

      const timeoutId = window.setTimeout(() => {
        if (ws.readyState === WebSocket.CONNECTING) {
          ws.close();
          if (this.connectReject) {
            const rej = this.connectReject;
            this.connectPromise = null;
            this.connectResolve = null;
            this.connectReject = null;
            rej(new Error('Multiplayer server connection timed out.'));
          }
        }
      }, 6500);

      ws.onopen = () => {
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
          rej(new Error('Could not reach multiplayer server. Live Co-Op requires a WebSocket host.'));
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
    await this.connect();
    this.sendRaw({ type: 'room:join', code, name, shipId, maxHp, maxShield });
  }

  public leaveRoom(): void {
    this.sendRaw({ type: 'room:leave' });
  }

  public updateLoadout(shipId: ShipId, maxHp: number, maxShield: number, name?: string): void {
    this.sendReliable({ type: 'room:update_loadout', name, shipId, maxHp, maxShield });
  }

  public toggleReady(ready: boolean): void {
    this.sendReliable({ type: 'room:toggle_ready', ready });
  }

  public startMatch(): void {
    this.sendReliable({ type: 'room:start' });
  }

  public setNextWaveReady(ready: boolean): void {
    this.sendReliable({ type: 'room:next_wave_ready', ready });
  }

  public forceNextWave(): void {
    this.sendReliable({ type: 'room:force_next_wave' });
  }

  public rematch(): void {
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
    this.sendRaw({ type: 'player:state', ...state });
  }

  public sendPlayerFire(shots: MpPlayerShot[]): void {
    if (shots.length === 0) return;
    this.sendRaw({ type: 'player:fire', shots: shots.slice(0, 12) });
  }

  public sendPlayerSpecial(
    specialId: PlayerSpecialId,
    name: string,
    color: string,
    x: number,
    y: number
  ): void {
    this.sendRaw({ type: 'player:special', specialId, name, color, x, y });
  }

  public sendRevivePulse(targetId: string, delta: number): void {
    this.sendRaw({ type: 'player:revive_pulse', targetId, delta });
  }

  public sendEnemyHit(enemyId: number, damage: number): void {
    this.sendRaw({ type: 'enemy:hit', enemyId, damage });
  }
}
