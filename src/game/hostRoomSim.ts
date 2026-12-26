import { getMissionSpec } from './missions';
import {
  MP_COLORS,
  MP_MAX_PLAYERS,
  type ClientToServerMessage,
  type MpBeamSpawn,
  type MpEnemyBulletSpawn,
  type MpEnemySnapshot,
  type MpPlayerSnapshot,
  type MpRoomPhase,
  type MpRoomSnapshot,
  type MpSpecialHazardSpawn,
  type ServerToClientMessage,
} from './multiplayerTypes';
import type { ShipId } from './types';

const ARENA_W = 760;
const ARENA_H = 880;
const TICK_MS = 50;
const TICK_DT = TICK_MS / 16.6667;
const VALID_SHIPS = new Set<ShipId>(['vanguard', 'phantom', 'aegis', 'solaris', 'tempest', 'valkyrie']);
const VALID_SPECIALS = new Set([
  'emp_shockwave',
  'rail_salvo',
  'cryo_stasis',
  'orbital_beam',
  'cluster_barrage',
  'singularity_overdrive',
]);

interface HostEnemy extends MpEnemySnapshot {
  baseX: number;
  targetY: number;
  phase: number;
  rotSpeed: number;
  fireTimer: number;
  patternIdx: number;
  specialTimer: number;
}

interface HostStation {
  id: number;
  x: number;
  y: number;
  targetY: number;
  r: number;
  stayTimer: number;
  dockedPlayerIds: string[];
}

export interface HostSimCallbacks {
  onBroadcast: (msg: ServerToClientMessage, excludePlayerId?: string) => void;
  onPhaseChange?: (phase: MpRoomPhase, snapshot: MpRoomSnapshot) => void;
}

function clampNum(raw: unknown, min: number, max: number, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Pilot';
  const cleaned = raw.replace(/[\r\n\t<>]/g, '').trim().slice(0, 16);
  return cleaned.length > 0 ? cleaned : 'Pilot';
}

function sanitizeShipId(raw: unknown): ShipId {
  if (typeof raw === 'string' && VALID_SHIPS.has(raw as ShipId)) {
    return raw as ShipId;
  }
  return 'vanguard';
}

/**
 * Pure browser-safe Co-Op room simulation matching server.ts so the host pilot
 * can run authoritative 20Hz rooms over WebRTC DataChannels + Firestore relay
 * when no dedicated Node WebSocket host is available (e.g., on Vercel).
 */
export class HostRoomSimulation {
  public readonly code: string;
  public phase: MpRoomPhase = 'LOBBY';
  public wave = 1;
  public waveKills = 0;
  public waveTarget = 10;
  public teamScore = 0;
  public hostId: string;
  public bossTelegraph: string | null = null;
  public players = new Map<string, MpPlayerSnapshot>();

  private bossSpawnedThisWave = false;
  private spawnTimer = 40;
  private stationSpawnTimer = 440;
  private nextEnemyId = 1;
  private nextStationId = 1;
  private globalTime = 0;
  private enemies: HostEnemy[] = [];
  private stations: HostStation[] = [];
  private callbacks: HostSimCallbacks;

  constructor(code: string, hostId: string, callbacks: HostSimCallbacks) {
    this.code = code;
    this.hostId = hostId;
    this.callbacks = callbacks;
  }

  public addOrUpdatePlayerLobby(info: {
    id: string;
    name: string;
    shipId: ShipId;
    color?: string;
    maxHp: number;
    maxShield: number;
    ready: boolean;
    nextWaveReady: boolean;
    connected?: boolean;
  }): boolean {
    const existing = this.players.get(info.id);
    if (existing) {
      existing.name = sanitizeName(info.name);
      existing.shipId = sanitizeShipId(info.shipId);
      existing.maxHp = Math.round(clampNum(info.maxHp, 3, 20, existing.maxHp));
      existing.maxShield = Math.round(clampNum(info.maxShield, 0, 15, existing.maxShield));
      if (this.phase === 'LOBBY') {
        existing.hp = existing.maxHp;
        existing.shield = existing.maxShield;
      }
      existing.ready = info.ready;
      existing.nextWaveReady = info.nextWaveReady;
      existing.connected = info.connected ?? true;
      return false;
    }

    if (this.players.size >= MP_MAX_PLAYERS) return false;
    const usedColors = new Set(Array.from(this.players.values()).map((p) => p.color));
    const color =
      info.color && info.color.length >= 4
        ? info.color
        : MP_COLORS.find((c) => !usedColors.has(c)) ?? MP_COLORS[this.players.size % MP_COLORS.length];
    const maxHp = Math.round(clampNum(info.maxHp, 3, 20, 5));
    const maxShield = Math.round(clampNum(info.maxShield, 0, 15, 2));

    this.players.set(info.id, {
      id: info.id,
      name: sanitizeName(info.name),
      color,
      shipId: sanitizeShipId(info.shipId),
      isHost: info.id === this.hostId,
      ready: info.id === this.hostId ? true : Boolean(info.ready),
      nextWaveReady: Boolean(info.nextWaveReady),
      x: ARENA_W / 2,
      y: ARENA_H - 118,
      tilt: 0,
      dashing: false,
      hp: maxHp,
      maxHp,
      shield: maxShield,
      maxShield,
      alive: true,
      reviveProgress: 0,
      score: 0,
      kills: 0,
      connected: info.connected ?? true,
    });
    return true;
  }

  public removePlayer(playerId: string): void {
    this.players.delete(playerId);
    if (this.phase === 'WAVE_SHOP' && this.players.size > 0) {
      const allReady = Array.from(this.players.values()).every((p) => p.nextWaveReady);
      if (allReady) {
        this.launchNextWave();
        return;
      }
    }
    this.emitState();
  }

  public getSnapshot(): MpRoomSnapshot {
    return {
      code: this.code,
      phase: this.phase,
      wave: this.wave,
      waveKills: this.waveKills,
      waveTarget: this.waveTarget,
      teamScore: Math.floor(this.teamScore),
      hostId: this.hostId,
      bossTelegraph: this.bossTelegraph,
      players: Array.from(this.players.values()).map((p) => ({ ...p })),
      enemies: this.enemies.map((e) => this.toEnemySnapshot(e)),
      stations: this.stations.map((s) => ({
        id: s.id,
        x: Math.round(s.x),
        y: Math.round(s.y),
        targetY: s.targetY,
        r: s.r,
        stayTimer: Math.max(0, Math.round(s.stayTimer)),
        dockedPlayerIds: [...s.dockedPlayerIds],
      })),
    };
  }

  public emitState(): void {
    this.callbacks.onBroadcast({ type: 'room:state', room: this.getSnapshot() });
  }

  private setPhase(next: MpRoomPhase): void {
    this.phase = next;
    const snap = this.getSnapshot();
    this.callbacks.onPhaseChange?.(next, snap);
    this.callbacks.onBroadcast({ type: 'room:state', room: snap });
  }

  private getScaleFactor(): number {
    return 1 + (Math.max(1, this.players.size) - 1) * 0.55;
  }

  private assignSpawnPositions(): void {
    const list = Array.from(this.players.values());
    const spacing = Math.min(130, (ARENA_W - 220) / Math.max(1, list.length));
    const startX = ARENA_W / 2 - ((list.length - 1) * spacing) / 2;
    list.forEach((p, idx) => {
      p.x = startX + idx * spacing;
      p.y = ARENA_H - 118;
      p.tilt = 0;
      p.dashing = false;
      p.alive = true;
      p.hp = p.maxHp;
      p.shield = p.maxShield;
      p.reviveProgress = 0;
      p.nextWaveReady = false;
    });
  }

  public startGame(): void {
    this.wave = 1;
    this.waveKills = 0;
    this.waveTarget = 10 + Math.max(0, this.players.size - 1) * 4;
    this.teamScore = 0;
    this.bossTelegraph = null;
    this.bossSpawnedThisWave = false;
    this.spawnTimer = 46;
    this.stationSpawnTimer = 440;
    this.enemies = [];
    this.stations = [];
    for (const p of this.players.values()) {
      p.score = 0;
      p.kills = 0;
      p.ready = false;
      p.nextWaveReady = false;
    }
    this.assignSpawnPositions();
    this.setPhase('PLAYING');
    const mission = getMissionSpec(1);
    this.callbacks.onBroadcast({
      type: 'room:banner',
      title: mission.missionTitle.toUpperCase(),
      subtitle: `${mission.sectorName} · ${this.players.size}P CO-OP`,
      color: '#38bdf8',
    });
  }

  public launchNextWave(): void {
    this.wave += 1;
    this.waveKills = 0;
    this.waveTarget = 10 + this.wave * 3 + Math.max(0, this.players.size - 1) * 4;
    this.bossSpawnedThisWave = false;
    this.bossTelegraph = null;
    this.spawnTimer = 36;
    this.stationSpawnTimer = 420;
    this.enemies = [];
    this.stations = [];
    for (const p of this.players.values()) {
      p.nextWaveReady = false;
      if (!p.alive) {
        p.alive = true;
        p.hp = Math.max(2, Math.ceil(p.maxHp * 0.5));
        p.shield = Math.min(p.maxShield, 1);
        p.reviveProgress = 0;
      }
    }
    this.setPhase('PLAYING');
    const mission = getMissionSpec(this.wave);
    this.callbacks.onBroadcast({
      type: 'room:banner',
      title: mission.missionTitle.toUpperCase(),
      subtitle: `${mission.sectorName} · ${mission.factionName}`,
      color: mission.enemyAccentColor,
    });
  }

  public handlePlayerMessage(playerId: string, msg: ClientToServerMessage): void {
    const player = this.players.get(playerId);
    if (!player) return;

    if (msg.type === 'room:update_loadout') {
      if (msg.name !== undefined) player.name = sanitizeName(msg.name);
      player.shipId = sanitizeShipId(msg.shipId);
      player.maxHp = Math.round(clampNum(msg.maxHp, 3, 20, player.maxHp));
      player.maxShield = Math.round(clampNum(msg.maxShield, 0, 15, player.maxShield));
      if (this.phase === 'LOBBY') {
        player.hp = player.maxHp;
        player.shield = player.maxShield;
      }
      this.emitState();
      return;
    }

    if (msg.type === 'room:toggle_ready') {
      player.ready = Boolean(msg.ready);
      this.emitState();
      return;
    }

    if (msg.type === 'room:start') {
      if (playerId === this.hostId && this.phase === 'LOBBY') this.startGame();
      return;
    }

    if (msg.type === 'room:next_wave_ready') {
      if (this.phase !== 'WAVE_SHOP') return;
      player.nextWaveReady = Boolean(msg.ready);
      const allReady = Array.from(this.players.values()).every((p) => p.nextWaveReady);
      if (allReady) this.launchNextWave();
      else this.emitState();
      return;
    }

    if (msg.type === 'room:force_next_wave') {
      if (playerId === this.hostId && this.phase === 'WAVE_SHOP') this.launchNextWave();
      return;
    }

    if (msg.type === 'room:rematch') {
      if (playerId === this.hostId) this.startGame();
      return;
    }

    if (msg.type === 'player:state') {
      player.x = clampNum(msg.x, 12, ARENA_W - 12, player.x);
      player.y = clampNum(msg.y, 16, ARENA_H - 16, player.y);
      player.tilt = clampNum(msg.tilt, -1, 1, 0);
      player.dashing = Boolean(msg.dashing);
      player.maxHp = Math.round(clampNum(msg.maxHp, 3, 20, player.maxHp));
      player.maxShield = Math.round(clampNum(msg.maxShield, 0, 15, player.maxShield));
      player.hp = Math.round(clampNum(msg.hp, 0, player.maxHp, player.hp));
      player.shield = Math.round(clampNum(msg.shield, 0, player.maxShield, player.shield));
      player.alive = Boolean(msg.alive) && player.hp > 0;
      if (player.alive) player.reviveProgress = 0;
      return;
    }

    if (msg.type === 'player:fire' && this.phase === 'PLAYING') {
      if (!Array.isArray(msg.shots)) return;
      const shots = msg.shots.slice(0, 12).map((s) => ({
        x: clampNum(s.x, -40, ARENA_W + 40, player.x),
        y: clampNum(s.y, -40, ARENA_H + 40, player.y),
        vx: clampNum(s.vx, -30, 30, 0),
        vy: clampNum(s.vy, -30, 30, -14),
        color: typeof s.color === 'string' && s.color.length <= 16 ? s.color : '#38bdf8',
        length: clampNum(s.length, 4, 54, 16),
        width: clampNum(s.width, 1, 10, 3),
        isMissile: Boolean(s.isMissile),
      }));
      this.callbacks.onBroadcast({ type: 'player:shots', playerId, shots }, playerId);
      return;
    }

    if (msg.type === 'player:special' && this.phase === 'PLAYING' && player.alive) {
      const specialId = VALID_SPECIALS.has(msg.specialId) ? msg.specialId : 'emp_shockwave';
      const x = clampNum(msg.x, 0, ARENA_W, player.x);
      const y = clampNum(msg.y, 0, ARENA_H, player.y);
      this.callbacks.onBroadcast({
        type: 'room:special_fx',
        playerId,
        specialId,
        name: typeof msg.name === 'string' ? msg.name.slice(0, 32) : 'EMP Shockwave',
        color: typeof msg.color === 'string' && msg.color.length <= 16 ? msg.color : '#38bdf8',
        x,
        y,
      });
      const dmgBase = specialId === 'cryo_stasis' ? 14 : specialId === 'singularity_overdrive' ? 28 : 18;
      const bossPct = specialId === 'singularity_overdrive' ? 0.2 : 0.14;
      for (let i = this.enemies.length - 1; i >= 0; i--) {
        const e = this.enemies[i];
        if (specialId === 'cryo_stasis') e.freezeTimer = 210;
        const dmg = e.kind === 'boss' ? Math.max(18, e.maxHp * bossPct) : dmgBase;
        e.hp -= dmg;
        e.flash = 8;
        if (e.hp <= 0) this.destroyEnemyAt(i, playerId);
      }
      return;
    }

    if (msg.type === 'player:revive_pulse' && this.phase === 'PLAYING' && player.alive) {
      const target = this.players.get(msg.targetId);
      if (!target || target.alive) return;
      if (Math.hypot(target.x - player.x, target.y - player.y) > 105) return;
      const delta = clampNum(msg.delta, 0, 0.2, 0.04);
      target.reviveProgress = Math.min(1, target.reviveProgress + delta);
      if (target.reviveProgress >= 1) {
        target.reviveProgress = 0;
        target.alive = true;
        target.hp = Math.max(2, Math.ceil(target.maxHp * 0.45));
        target.shield = Math.min(target.maxShield, 1);
        this.callbacks.onBroadcast({
          type: 'room:revived',
          targetId: target.id,
          byId: playerId,
          x: target.x,
          y: target.y,
        });
      }
      return;
    }

    if (msg.type === 'enemy:hit' && this.phase === 'PLAYING') {
      const enemyId = Number(msg.enemyId);
      const dmg = clampNum(msg.damage, 0.1, 35, 1);
      const idx = this.enemies.findIndex((e) => e.id === enemyId);
      if (idx === -1) return;
      const enemy = this.enemies[idx];
      enemy.hp -= dmg;
      enemy.flash = 4;
      if (enemy.hp <= 0) this.destroyEnemyAt(idx, playerId);
    }
  }

  private toEnemySnapshot(e: HostEnemy): MpEnemySnapshot {
    return {
      id: e.id,
      kind: e.kind,
      x: Math.round(e.x * 10) / 10,
      y: Math.round(e.y * 10) / 10,
      vx: e.vx,
      vy: e.vy,
      r: e.r,
      hp: Math.ceil(e.hp * 10) / 10,
      maxHp: e.maxHp,
      rot: Math.round(e.rot * 100) / 100,
      aimAngle: Math.round(e.aimAngle * 100) / 100,
      chargeTimer: Math.max(0, Math.round(e.chargeTimer)),
      specialTelegraph: Math.max(0, Math.round(e.specialTelegraph)),
      freezeTimer: Math.max(0, Math.round(e.freezeTimer)),
      flash: Math.max(0, Math.round(e.flash)),
      points: e.points,
      bossName: e.bossName,
      bossId: e.bossId,
      hullColor: e.hullColor,
      accentColor: e.accentColor,
    };
  }

  private pickAlivePlayer(): MpPlayerSnapshot | null {
    const alive = Array.from(this.players.values()).filter((p) => p.alive);
    if (alive.length === 0) return null;
    return alive[Math.floor(Math.random() * alive.length)];
  }

  private spawnEnemy(): void {
    const mission = getMissionSpec(this.wave);
    const scale = this.getScaleFactor();
    const mix = mission.enemyMix;
    const roll = Math.random();
    let kind: HostEnemy['kind'] = 'scout';
    let acc = mix.asteroid;
    if (roll < acc) kind = 'asteroid';
    else if (roll < (acc += mix.scout)) kind = 'scout';
    else if (roll < (acc += mix.interceptor)) kind = 'interceptor';
    else if (roll < (acc += mix.sniper)) kind = 'sniper';
    else kind = 'cruiser';

    if (kind === 'asteroid') {
      const r = Math.random() * 18 + 18;
      const hp = Math.max(2, Math.ceil((r / 9) * (1 + this.wave * 0.12) * Math.min(1.8, scale)));
      this.enemies.push({
        id: this.nextEnemyId++,
        kind: 'asteroid',
        x: Math.random() * (ARENA_W - r * 2 - 20) + r + 10,
        y: -r - 20,
        baseX: 0,
        targetY: 0,
        vx: (Math.random() - 0.5) * 1.4,
        vy: Math.random() * 1.6 + 1.4 + this.wave * 0.08,
        r,
        hp,
        maxHp: hp,
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 0.045,
        phase: 0,
        fireTimer: 999,
        chargeTimer: 0,
        aimAngle: 0,
        patternIdx: 0,
        specialTimer: 999,
        specialTelegraph: 0,
        freezeTimer: 0,
        flash: 0,
        points: 40,
        hullColor: this.wave === 3 ? '#164e63' : '#1e293b',
        accentColor: mission.enemyAccentColor,
      });
      return;
    }

    if (kind === 'scout') {
      const hp = (2.4 + this.wave * 0.5) * scale;
      this.enemies.push({
        id: this.nextEnemyId++,
        kind: 'scout',
        x: Math.random() * (ARENA_W - 80) + 40,
        y: -30,
        baseX: 0,
        targetY: 0,
        vx: (Math.random() - 0.5) * 0.8,
        vy: 2.35 + this.wave * 0.1,
        r: 18,
        hp,
        maxHp: hp,
        rot: 0,
        rotSpeed: 0,
        phase: 0,
        fireTimer: 48 + Math.random() * 34,
        chargeTimer: 0,
        aimAngle: Math.PI / 2,
        patternIdx: 0,
        specialTimer: 999,
        specialTelegraph: 0,
        freezeTimer: 0,
        flash: 0,
        points: 60 + this.wave * 6,
        hullColor: mission.enemyHullColor,
        accentColor: mission.enemyAccentColor,
      });
    } else if (kind === 'interceptor') {
      const startX = Math.random() * (ARENA_W - 180) + 90;
      const hp = (2.7 + this.wave * 0.5) * scale;
      this.enemies.push({
        id: this.nextEnemyId++,
        kind: 'interceptor',
        x: startX,
        y: -30,
        baseX: startX,
        targetY: 0,
        vx: 0,
        vy: 2.2 + this.wave * 0.1,
        r: 17,
        hp,
        maxHp: hp,
        rot: 0,
        rotSpeed: 0,
        phase: Math.random() * Math.PI * 2,
        fireTimer: 72,
        chargeTimer: 0,
        aimAngle: Math.PI / 2,
        patternIdx: 0,
        specialTimer: 999,
        specialTelegraph: 0,
        freezeTimer: 0,
        flash: 0,
        points: 80 + this.wave * 8,
        hullColor: mission.enemyHullColor,
        accentColor: mission.enemyAccentColor,
      });
    } else if (kind === 'sniper') {
      const hp = (4 + this.wave * 0.75) * scale;
      this.enemies.push({
        id: this.nextEnemyId++,
        kind: 'sniper',
        x: Math.random() * (ARENA_W - 120) + 60,
        y: -35,
        baseX: 0,
        targetY: 110 + Math.random() * 140,
        vx: 0,
        vy: 2.7,
        r: 20,
        hp,
        maxHp: hp,
        rot: 0,
        rotSpeed: 0,
        phase: 0,
        fireTimer: 74,
        chargeTimer: 0,
        aimAngle: Math.PI / 2,
        patternIdx: 0,
        specialTimer: 999,
        specialTelegraph: 0,
        freezeTimer: 0,
        flash: 0,
        points: 120 + this.wave * 10,
        hullColor: mission.enemyHullColor,
        accentColor: mission.enemyAccentColor,
      });
    } else {
      const hp = (9 + this.wave * 2.2) * scale;
      this.enemies.push({
        id: this.nextEnemyId++,
        kind: 'cruiser',
        x: Math.random() * (ARENA_W - 140) + 70,
        y: -48,
        baseX: 0,
        targetY: 0,
        vx: (Math.random() > 0.5 ? 1 : -1) * 0.95,
        vy: 1.0 + this.wave * 0.05,
        r: 30,
        hp,
        maxHp: hp,
        rot: 0,
        rotSpeed: 0,
        phase: 0,
        fireTimer: 66,
        chargeTimer: 0,
        aimAngle: Math.PI / 2,
        patternIdx: 0,
        specialTimer: 999,
        specialTelegraph: 0,
        freezeTimer: 0,
        flash: 0,
        points: 190 + this.wave * 15,
        hullColor: mission.enemyHullColor,
        accentColor: mission.enemyAccentColor,
      });
    }
  }

  private spawnBoss(): void {
    const mission = getMissionSpec(this.wave);
    const scale = this.getScaleFactor();
    const hp = Math.round((84 + this.wave * 48) * scale);
    this.bossTelegraph = null;
    this.enemies.push({
      id: this.nextEnemyId++,
      kind: 'boss',
      x: ARENA_W / 2,
      y: -95,
      baseX: ARENA_W / 2,
      targetY: 132,
      vx: 1.85 + this.wave * 0.08,
      vy: 1.55,
      r: 62,
      hp,
      maxHp: hp,
      rot: 0,
      rotSpeed: 0,
      phase: 0,
      fireTimer: 55,
      chargeTimer: 0,
      aimAngle: Math.PI / 2,
      patternIdx: 0,
      specialTimer: 165,
      specialTelegraph: 0,
      freezeTimer: 0,
      flash: 0,
      points: 700 * this.wave,
      bossName: mission.bossName,
      bossId: mission.bossId,
      hullColor: mission.enemyHullColor,
      accentColor: mission.enemyAccentColor,
    });
    this.callbacks.onBroadcast({
      type: 'room:banner',
      title: mission.bossName,
      subtitle: `SPECIAL THREAT: ${mission.bossSpecialName.toUpperCase()}`,
      color: '#ef4444',
    });
  }

  private triggerBossSpecial(
    boss: HostEnemy,
    bulletsOut: MpEnemyBulletSpawn[],
    beamsOut: MpBeamSpawn[],
    hazardsOut: MpSpecialHazardSpawn[]
  ): void {
    const mission = getMissionSpec(this.wave);
    const target = this.pickAlivePlayer();
    const tx = target ? target.x : ARENA_W / 2;
    const ty = target ? target.y : ARENA_H - 120;
    this.bossTelegraph = null;

    if (mission.bossSpecialId === 'thermal_cutter') {
      for (const offset of [-0.28, 0.28]) {
        beamsOut.push({
          x: boss.x + (offset < 0 ? -34 : 34),
          y: boss.y + 30,
          angle: Math.PI / 2 + offset,
          width: 24,
          length: 920,
          telegraph: 0,
          active: 38,
          color: '#f59e0b',
        });
      }
      for (let k = -2; k <= 2; k++) {
        const ang = Math.PI / 2 + k * 0.22;
        bulletsOut.push({
          x: boss.x,
          y: boss.y + 28,
          vx: Math.cos(ang) * 4.5,
          vy: Math.sin(ang) * 4.5,
          r: 6,
          color: '#fbbf24',
        });
      }
    } else if (mission.bossSpecialId === 'rail_crossfire') {
      const baseAng = Math.atan2(ty - boss.y, tx - boss.x);
      for (const ox of [-46, 46]) {
        beamsOut.push({
          x: boss.x + ox,
          y: boss.y + 24,
          angle: Math.atan2(ty - (boss.y + 24), tx - (boss.x + ox)),
          width: 18,
          length: 950,
          telegraph: 0,
          active: 26,
          color: '#fb7185',
        });
        bulletsOut.push({
          x: boss.x + ox,
          y: boss.y + 24,
          vx: Math.cos(baseAng) * 9.5,
          vy: Math.sin(baseAng) * 9.5,
          r: 6,
          color: '#fb7185',
          isRail: true,
        });
      }
    } else if (mission.bossSpecialId === 'cryo_shatter') {
      for (const ox of [-44, 44]) {
        hazardsOut.push({
          kind: 'cryo_bomb',
          x: boss.x + ox,
          y: boss.y + 24,
          vx: (tx - (boss.x + ox)) * 0.006,
          vy: 3.1,
          r: 15,
          timer: 68,
          color: '#67e8f9',
        });
      }
    } else if (mission.bossSpecialId === 'solar_beam') {
      for (const laneX of [tx, Math.max(80, Math.min(ARENA_W - 80, boss.x))]) {
        beamsOut.push({
          x: laneX,
          y: 0,
          angle: Math.PI / 2,
          width: 58,
          length: ARENA_H + 40,
          telegraph: 0,
          active: 44,
          color: '#fde047',
        });
      }
    } else if (mission.bossSpecialId === 'void_mines') {
      for (let m = 0; m < 4; m++) {
        const mx = 95 + m * ((ARENA_W - 190) / 3) + (Math.random() - 0.5) * 32;
        hazardsOut.push({
          kind: 'void_mine',
          x: boss.x,
          y: boss.y + 20,
          vx: (mx - boss.x) / 28,
          vy: 2.8 + Math.random() * 2.2,
          r: 16,
          timer: 195,
          color: '#a78bfa',
        });
      }
    } else {
      for (let k = 0; k < 14; k++) {
        const ang = this.globalTime * 0.1 + (k / 14) * Math.PI * 2;
        bulletsOut.push({
          x: boss.x,
          y: boss.y + 12,
          vx: Math.cos(ang) * 4.7,
          vy: Math.sin(ang) * 4.7,
          r: 6,
          color: '#38bdf8',
        });
      }
      beamsOut.push({
        x: boss.x,
        y: boss.y + 24,
        angle: Math.atan2(ty - boss.y, tx - boss.x),
        width: 34,
        length: 920,
        telegraph: 0,
        active: 34,
        color: '#a855f7',
      });
    }
  }

  private destroyEnemyAt(idx: number, byPlayerId: string): void {
    const e = this.enemies[idx];
    if (!e) return;
    this.enemies.splice(idx, 1);

    const isBoss = e.kind === 'boss';
    const attacker = this.players.get(byPlayerId);
    if (attacker) {
      attacker.kills += 1;
      attacker.score += e.points;
    }
    this.teamScore += e.points;

    const color = e.kind === 'asteroid' ? '#f59e0b' : isBoss ? '#ef4444' : e.accentColor;
    this.callbacks.onBroadcast({
      type: 'room:enemy_destroyed',
      id: e.id,
      kind: e.kind,
      x: Math.round(e.x),
      y: Math.round(e.y),
      r: e.r,
      color,
      byPlayerId,
      points: e.points,
    });

    if (isBoss) {
      this.bossTelegraph = null;
      for (const p of this.players.values()) p.nextWaveReady = false;
      this.setPhase('WAVE_SHOP');
    } else {
      this.waveKills += 1;
    }
  }

  public step(emitTick = true): void {
    if (this.phase !== 'PLAYING' || this.players.size === 0) return;

    this.globalTime += TICK_DT;
    const mission = getMissionSpec(this.wave);
    const bulletsOut: MpEnemyBulletSpawn[] = [];
    const beamsOut: MpBeamSpawn[] = [];
    const hazardsOut: MpSpecialHazardSpawn[] = [];

    const hasBoss = this.enemies.some((e) => e.kind === 'boss');
    if (!hasBoss) {
      if (this.waveKills >= this.waveTarget) {
        if (!this.bossSpawnedThisWave) {
          this.bossSpawnedThisWave = true;
          this.spawnBoss();
        }
      } else {
        this.spawnTimer -= TICK_DT;
        if (this.spawnTimer <= 0) {
          this.spawnEnemy();
          const rateBoost = Math.min(12, (this.players.size - 1) * 4);
          this.spawnTimer = Math.max(14, 42 - this.wave * 2.8 - rateBoost);
        }
      }
    }

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.flash > 0) e.flash = Math.max(0, e.flash - TICK_DT);
      if (e.freezeTimer > 0) e.freezeTimer = Math.max(0, e.freezeTimer - TICK_DT);
      const moveFactor = e.freezeTimer > 0 ? 0.22 : 1;

      const target = this.pickAlivePlayer();
      const tx = target ? target.x : ARENA_W / 2;
      const ty = target ? target.y : ARENA_H - 120;

      if (e.kind === 'asteroid') {
        e.x += e.vx * moveFactor * TICK_DT;
        e.y += e.vy * moveFactor * TICK_DT;
        e.rot += e.rotSpeed * moveFactor * TICK_DT;
      } else if (e.kind === 'scout') {
        e.x += e.vx * moveFactor * TICK_DT;
        e.y += e.vy * moveFactor * TICK_DT;
        if (e.freezeTimer <= 0) {
          e.fireTimer -= TICK_DT;
          if (e.fireTimer <= 0 && e.y > 24 && e.y < ARENA_H * 0.65) {
            e.fireTimer = Math.max(52, 108 - this.wave * 4);
            const ang = Math.atan2(ty - e.y, tx - e.x);
            bulletsOut.push({
              x: e.x,
              y: e.y + 14,
              vx: Math.cos(ang) * 4.5,
              vy: Math.sin(ang) * 4.5,
              r: 5,
              color: e.accentColor,
            });
          }
        }
      } else if (e.kind === 'interceptor') {
        e.phase += 0.058 * moveFactor * TICK_DT;
        e.x = Math.max(28, Math.min(ARENA_W - 28, e.baseX + Math.sin(e.phase) * 85));
        e.y += e.vy * moveFactor * TICK_DT;
        if (e.freezeTimer <= 0) {
          e.fireTimer -= TICK_DT;
          if (e.fireTimer <= 0 && e.y > 20 && e.y < ARENA_H * 0.62) {
            e.fireTimer = 92;
            bulletsOut.push({
              x: e.x,
              y: e.y + 12,
              vx: 0,
              vy: 5.4,
              r: 5,
              color: e.accentColor,
            });
          }
        }
      } else if (e.kind === 'sniper') {
        if (e.y < e.targetY) {
          e.y += e.vy * moveFactor * TICK_DT;
        } else if (e.freezeTimer <= 0) {
          if (e.chargeTimer > 0) {
            e.chargeTimer -= TICK_DT;
            if (e.chargeTimer <= 0) {
              bulletsOut.push({
                x: e.x,
                y: e.y + 16,
                vx: Math.cos(e.aimAngle) * 11.2,
                vy: Math.sin(e.aimAngle) * 11.2,
                r: 5.5,
                color: '#fb7185',
                isRail: true,
              });
              e.fireTimer = 105;
            }
          } else {
            e.fireTimer -= TICK_DT;
            e.aimAngle = Math.atan2(ty - e.y, tx - e.x);
            if (e.fireTimer <= 0) e.chargeTimer = 42;
          }
          e.y += 0.25 * TICK_DT;
        }
      } else if (e.kind === 'cruiser') {
        e.x += e.vx * moveFactor * TICK_DT;
        if (e.x < e.r + 14 || e.x > ARENA_W - e.r - 14) e.vx *= -1;
        e.y += e.vy * moveFactor * TICK_DT;
        if (e.freezeTimer <= 0) {
          e.fireTimer -= TICK_DT;
          if (e.fireTimer <= 0 && e.y > 24 && e.y < ARENA_H * 0.64) {
            e.fireTimer = 90;
            for (const offset of [-0.3, 0, 0.3]) {
              const ang = Math.PI / 2 + offset;
              bulletsOut.push({
                x: e.x,
                y: e.y + 20,
                vx: Math.cos(ang) * 4.6,
                vy: Math.sin(ang) * 4.6,
                r: 6,
                color: e.accentColor,
              });
            }
          }
        }
      } else if (e.kind === 'boss') {
        const enraged = e.hp <= e.maxHp * 0.5;
        if (e.y < e.targetY) {
          e.y += e.vy * moveFactor * TICK_DT;
        } else if (e.freezeTimer <= 0) {
          e.x += e.vx * (enraged ? 1.4 : 1) * TICK_DT;
          if (e.x < e.r + 32 || e.x > ARENA_W - e.r - 32) e.vx *= -1;

          if (e.specialTelegraph > 0) {
            e.specialTelegraph -= TICK_DT;
            if (e.specialTelegraph <= 0) {
              this.triggerBossSpecial(e, bulletsOut, beamsOut, hazardsOut);
              e.specialTimer = enraged ? 195 : 255;
            }
          } else {
            e.specialTimer -= TICK_DT;
            if (e.specialTimer <= 0) {
              e.specialTelegraph = 56;
              this.bossTelegraph = mission.bossSpecialTelegraph;
              if (mission.bossSpecialId === 'thermal_cutter') {
                for (const offset of [-0.28, 0.28]) {
                  beamsOut.push({
                    x: e.x + (offset < 0 ? -34 : 34),
                    y: e.y + 30,
                    angle: Math.PI / 2 + offset,
                    width: 24,
                    length: 920,
                    telegraph: 56,
                    active: 0,
                    color: '#f59e0b',
                  });
                }
              } else if (mission.bossSpecialId === 'rail_crossfire') {
                for (const ox of [-46, 46]) {
                  beamsOut.push({
                    x: e.x + ox,
                    y: e.y + 24,
                    angle: Math.atan2(ty - (e.y + 24), tx - (e.x + ox)),
                    width: 18,
                    length: 950,
                    telegraph: 56,
                    active: 0,
                    color: '#fb7185',
                  });
                }
              } else if (mission.bossSpecialId === 'solar_beam') {
                for (const laneX of [tx, Math.max(80, Math.min(ARENA_W - 80, e.x))]) {
                  beamsOut.push({
                    x: laneX,
                    y: 0,
                    angle: Math.PI / 2,
                    width: 58,
                    length: ARENA_H + 40,
                    telegraph: 56,
                    active: 0,
                    color: '#fde047',
                  });
                }
              }
            }
          }

          e.fireTimer -= TICK_DT;
          if (e.fireTimer <= 0) {
            e.patternIdx = (e.patternIdx + 1) % (enraged ? 4 : 3);
            if (e.patternIdx === 0) {
              e.fireTimer = enraged ? 36 : 48;
              const count = enraged ? 10 : 7;
              for (let k = 0; k < count; k++) {
                const ang = (k / (count - 1)) * Math.PI * 0.78 + Math.PI * 0.11;
                bulletsOut.push({
                  x: e.x,
                  y: e.y + 28,
                  vx: Math.cos(ang) * (enraged ? 4.8 : 4.2),
                  vy: Math.sin(ang) * (enraged ? 4.8 : 4.2),
                  r: 6,
                  color: e.accentColor,
                });
              }
            } else if (e.patternIdx === 1) {
              e.fireTimer = enraged ? 26 : 34;
              const ang = Math.atan2(ty - e.y, tx - e.x);
              for (const ox of [-36, 36]) {
                bulletsOut.push({
                  x: e.x + ox,
                  y: e.y + 24,
                  vx: Math.cos(ang) * 6.0,
                  vy: Math.sin(ang) * 6.0,
                  r: 6,
                  color: '#f59e0b',
                });
              }
            } else if (e.patternIdx === 2) {
              e.fireTimer = enraged ? 30 : 40;
              for (let ox = -54; ox <= 54; ox += 27) {
                bulletsOut.push({
                  x: e.x + ox,
                  y: e.y + 30,
                  vx: ox * 0.016,
                  vy: 5.3,
                  r: 5.5,
                  color: e.accentColor,
                });
              }
            } else {
              e.fireTimer = 28;
              const baseAng = this.globalTime * 0.12;
              for (let k = 0; k < 10; k++) {
                const ang = baseAng + (k / 10) * Math.PI * 2;
                bulletsOut.push({
                  x: e.x,
                  y: e.y + 10,
                  vx: Math.cos(ang) * 4.4,
                  vy: Math.sin(ang) * 4.4,
                  r: 5.5,
                  color: '#f43f5e',
                });
              }
            }
          }
        }
      }

      if (e.y > ARENA_H + e.r + 45) {
        this.enemies.splice(i, 1);
      }
    }

    if (this.stations.length === 0) {
      this.stationSpawnTimer -= TICK_DT;
      if (this.stationSpawnTimer <= 0) {
        this.stationSpawnTimer = 880;
        this.stations.push({
          id: this.nextStationId++,
          x: Math.random() * (ARENA_W - 220) + 110,
          y: -70,
          targetY: ARENA_H * 0.44 + (Math.random() - 0.5) * 90,
          r: 76,
          stayTimer: 620,
          dockedPlayerIds: [],
        });
      }
    }

    for (let i = this.stations.length - 1; i >= 0; i--) {
      const st = this.stations[i];
      if (st.y < st.targetY && st.stayTimer > 0) st.y += 1.9 * TICK_DT;
      else if (st.stayTimer > 0) st.stayTimer -= TICK_DT;
      else st.y += 1.6 * TICK_DT;
      st.dockedPlayerIds = [];
      for (const p of this.players.values()) {
        if (p.alive && Math.hypot(p.x - st.x, p.y - st.y) < st.r + 16) {
          st.dockedPlayerIds.push(p.id);
        }
      }
      if (st.y > ARENA_H + 95) this.stations.splice(i, 1);
    }

    if (bulletsOut.length > 0) {
      this.callbacks.onBroadcast({ type: 'room:enemy_bullets', bullets: bulletsOut });
    }
    if (beamsOut.length > 0) {
      this.callbacks.onBroadcast({ type: 'room:boss_beams', beams: beamsOut });
    }
    if (hazardsOut.length > 0) {
      this.callbacks.onBroadcast({ type: 'room:special_hazards', hazards: hazardsOut });
    }

    if (this.players.size > 0 && Array.from(this.players.values()).every((p) => !p.alive)) {
      this.bossTelegraph = null;
      this.setPhase('GAME_OVER');
      return;
    }

    if (emitTick) {
      this.callbacks.onBroadcast({
        type: 'room:tick',
        payload: {
          wave: this.wave,
          waveKills: this.waveKills,
          waveTarget: this.waveTarget,
          teamScore: Math.floor(this.teamScore),
          bossTelegraph: this.bossTelegraph,
          players: Array.from(this.players.values()).map((p) => ({ ...p })),
          enemies: this.enemies.map((e) => this.toEnemySnapshot(e)),
          stations: this.stations.map((s) => ({
            id: s.id,
            x: Math.round(s.x),
            y: Math.round(s.y),
            targetY: s.targetY,
            r: s.r,
            stayTimer: Math.max(0, Math.round(s.stayTimer)),
            dockedPlayerIds: [...s.dockedPlayerIds],
          })),
        },
      });
    }
  }
}
