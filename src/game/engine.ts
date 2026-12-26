import { soundEngine } from './audio';
import { getMissionSpec, MissionSpec } from './missions';
import type { MultiplayerClient } from './multiplayerClient';
import type {
  MpBeamSpawn,
  MpEnemyBulletSpawn,
  MpPlayerShot,
  MpPlayerSnapshot,
  MpRoomSnapshot,
  MpSpecialHazardSpawn,
  MpStationSnapshot,
  MpTickPayload,
  ServerToClientMessage,
} from './multiplayerTypes';
import { SHIP_SPECS } from './ships';
import {
  BossHudInfo,
  GameScreen,
  HudSnapshot,
  PermanentUpgrades,
  PilotProfile,
  RunSummary,
  ShipId,
  TacticalModuleId,
  UpgradeKey,
} from './types';

export const ARENA_W = 760;
export const ARENA_H = 880;

interface Star {
  x: number;
  y: number;
  size: number;
  speed: number;
  alpha: number;
  color: string;
}

interface DustCloud {
  x: number;
  y: number;
  r: number;
  speed: number;
  color: string;
}

interface Afterimage {
  x: number;
  y: number;
  tilt: number;
  life: number;
  maxLife: number;
}

interface Bullet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  dmg: number;
  color: string;
  length: number;
  width: number;
  pierceLeft: number;
  hitIds: Set<number>;
  isMissile?: boolean;
  missileLife?: number;
}

interface EnemyBullet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  color: string;
  isRail?: boolean;
}

type EnemyKind = 'asteroid' | 'scout' | 'interceptor' | 'sniper' | 'cruiser' | 'boss';

interface Enemy {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  baseX: number;
  targetY: number;
  vx: number;
  vy: number;
  r: number;
  hp: number;
  maxHp: number;
  rot: number;
  rotSpeed: number;
  phase: number;
  fireTimer: number;
  chargeTimer: number;
  aimAngle: number;
  patternIdx: number;
  specialTimer: number;
  specialTelegraph: number;
  freezeTimer: number;
  points: number;
  flash: number;
  pts?: Array<{ x: number; y: number }>;
  bossName?: string;
  bossId?: MissionSpec['bossId'];
  hullColor: string;
  accentColor: string;
}

interface BeamHazard {
  x: number;
  y: number;
  angle: number;
  width: number;
  length: number;
  telegraph: number;
  active: number;
  color: string;
  hitCooldown: number;
}

interface SpecialHazard {
  kind: 'cryo_bomb' | 'void_mine';
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  timer: number;
  pulse: number;
  color: string;
}

interface PlayerBeam {
  x: number;
  y: number;
  width: number;
  life: number;
  maxLife: number;
  tickAccum: number;
  color: string;
}

type PowerupKind = 'triple' | 'rapid' | 'shield' | 'heal';

interface Powerup {
  x: number;
  y: number;
  vy: number;
  r: number;
  kind: PowerupKind;
  pulse: number;
}

interface ScoreOrb {
  x: number;
  y: number;
  vx: number;
  vy: number;
  value: number;
  life: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  color: string;
  drag: number;
}

interface ShockRing {
  x: number;
  y: number;
  r: number;
  maxR: number;
  color: string;
  lineWidth: number;
  life: number;
  maxLife: number;
}

interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  size: number;
  life: number;
  maxLife: number;
}

interface ChargingStation {
  id: number;
  x: number;
  y: number;
  targetY: number;
  r: number;
  rot: number;
  stayTimer: number;
  pulse: number;
  docked: boolean;
  dockedPlayerIds: string[];
  shieldProgress: number;
  hullProgress: number;
  soundTickAccum: number;
}

interface RemotePlayerState {
  id: string;
  name: string;
  color: string;
  shipId: ShipId;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  tilt: number;
  targetTilt: number;
  dashing: boolean;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  alive: boolean;
  reviveProgress: number;
}

interface RemoteShot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  length: number;
  width: number;
  isMissile?: boolean;
  life: number;
}

interface PlayerState {
  shipId: ShipId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  energy: number; // 0..100 Reactor Energy
  baseSpeed: number;
  fireDelay: number;
  baseDamage: number;
  piercing: boolean;
  naturalSpread: boolean;
  novaMult: number;
  chargeEfficiency: number;
  shootTimer: number;
  missileCounter: number;
  tripleTimer: number;
  rapidTimer: number;
  invulnTimer: number;
  dashTimer: number;
  dashCooldown: number;
  dashMaxCooldown: number;
  novaCharge: number;
  droneCount: number;
  homingLevel: number;
  tilt: number;
  afterimages: Afterimage[];
}

export interface EngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onWaveShopOpen: (waveCompleted: number) => void;
  onGameOver: (summary: RunSummary) => void;
  onPauseToggleRequested: () => void;
  onMuteToggleRequested: () => void;
}

export class GalaxyEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private callbacks: EngineCallbacks;

  private rafId: number | null = null;
  private lastTime = 0;
  private globalTime = 0;
  private hudEmitAccum = 0;
  private screen: GameScreen = 'TITLE_MENU';

  private keys: Record<string, boolean> = {};
  private mouseDown = false;
  private pointerActive = false;
  private pointerTarget: { x: number; y: number } | null = null;
  private autoFire = false;

  private nextEnemyId = 1;
  private score = 0; // Spendable accumulated score in current run
  private totalScoreEarned = 0;
  private scoreSpentInShop = 0;
  private highScore = 0;
  private combo = 1;
  private maxCombo = 1;
  private comboTimer = 0;
  private wave = 1;
  private waveKills = 0;
  private waveTarget = 12;
  private enemiesDestroyed = 0;
  private bossesDefeated = 0;
  private spawnTimer = 32;
  private stationSpawnTimer = 520;
  private bossSpawnedThisWave = false;
  private hitStopTimer = 0;
  private launchIntroTimer = 0;
  private shake = 0;
  private damageFlash = 0;
  private novaFlash = 0;
  private isChargingInArena = false;
  private bannerText: { title: string; subtitle: string; color: string; life: number; maxLife: number } | null =
    null;

  private stars: Star[] = [];
  private clouds: DustCloud[] = [];
  private player: PlayerState;
  private bullets: Bullet[] = [];
  private enemyBullets: EnemyBullet[] = [];
  private enemies: Enemy[] = [];
  private beamHazards: BeamHazard[] = [];
  private specialHazards: SpecialHazard[] = [];
  private playerBeams: PlayerBeam[] = [];
  private stations: ChargingStation[] = [];
  private powerups: Powerup[] = [];
  private orbs: ScoreOrb[] = [];
  private particles: Particle[] = [];
  private rings: ShockRing[] = [];
  private floatingTexts: FloatingText[] = [];
  private bossTelegraphText: string | null = null;

  // Co-Op Multiplayer State
  private mpEnabled = false;
  private mpClient: MultiplayerClient | null = null;
  private mpLocalPlayerId: string | null = null;
  private mpLocalDowned = false;
  private mpLocalReviveProgress = 0;
  private mpStateSendAccum = 0;
  private mpReviveSendAccum = 0;
  private mpTeamScore = 0;
  private mpReviveTargetId: string | null = null;
  private mpRemotePlayers = new Map<string, RemotePlayerState>();
  private mpRemoteShots: RemoteShot[] = [];
  private mpEnemyTargets = new Map<
    number,
    {
      x: number;
      y: number;
      rot: number;
      aimAngle: number;
      hp: number;
      maxHp: number;
      chargeTimer: number;
      specialTelegraph: number;
      freezeTimer: number;
      flash: number;
    }
  >();
  private mpAsteroidPts = new Map<number, Array<{ x: number; y: number }>>();

  constructor(canvas: HTMLCanvasElement, callbacks: EngineCallbacks) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not initialize 2D canvas context.');
    }
    this.ctx = context;
    this.callbacks = callbacks;
    this.player = this.createPlayer('vanguard', {
      weapon: 0,
      speed: 0,
      hull: 0,
      shield: 0,
      dash: 0,
    });

    this.configureCanvasDpr();
    this.initBackdrop();
    this.bindEvents();

    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  private configureCanvasDpr(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = ARENA_W * dpr;
    this.canvas.height = ARENA_H * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private initBackdrop(): void {
    this.stars = [];
    for (let i = 0; i < 150; i++) {
      const depth = Math.random();
      let color = '#e2e8f0';
      if (depth > 0.88) color = '#fcd34d';
      else if (depth > 0.72) color = '#bae6fd';
      this.stars.push({
        x: Math.random() * ARENA_W,
        y: Math.random() * ARENA_H,
        size: depth * 1.9 + 0.6,
        speed: depth * 3.1 + 0.35,
        alpha: depth * 0.65 + 0.25,
        color,
      });
    }

    this.clouds = [
      { x: ARENA_W * 0.22, y: ARENA_H * 0.25, r: 280, speed: 0.18, color: 'rgba(56, 189, 248, 0.04)' },
      { x: ARENA_W * 0.78, y: ARENA_H * 0.62, r: 300, speed: 0.24, color: 'rgba(245, 158, 11, 0.035)' },
      { x: ARENA_W * 0.48, y: ARENA_H * 0.88, r: 250, speed: 0.14, color: 'rgba(99, 102, 241, 0.035)' },
    ];
  }

  private createPlayer(shipId: ShipId, upgrades: PermanentUpgrades): PlayerState {
    const spec = SHIP_SPECS[shipId];
    const maxHp = spec.baseHp + upgrades.hull;
    const maxShield = spec.baseShield + upgrades.shield;
    const dashMaxCooldown = Math.max(24, Math.round(spec.dashCooldown * (1 - upgrades.dash * 0.1)));
    const baseDamage = spec.damage * (1 + upgrades.weapon * 0.18);
    const baseSpeed = spec.baseSpeed * (1 + upgrades.speed * 0.1);

    return {
      shipId,
      x: ARENA_W / 2,
      y: ARENA_H - 110,
      vx: 0,
      vy: 0,
      radius: 16,
      hp: maxHp,
      maxHp,
      shield: maxShield,
      maxShield,
      energy: 100,
      baseSpeed,
      fireDelay: spec.fireDelay,
      baseDamage,
      piercing: spec.piercing,
      naturalSpread: spec.naturalSpread,
      novaMult: spec.novaMult,
      chargeEfficiency: spec.chargeEfficiency,
      shootTimer: 0,
      missileCounter: 0,
      tripleTimer: 0,
      rapidTimer: 0,
      invulnTimer: 45,
      dashTimer: 0,
      dashCooldown: 0,
      dashMaxCooldown,
      novaCharge: 40,
      droneCount: spec.startsWithDrone ? 1 : 0,
      homingLevel: spec.startsWithMissiles ? 1 : 0,
      tilt: 0,
      afterimages: [],
    };
  }

  public setScreen(screen: GameScreen): void {
    this.screen = screen;
    if (screen !== 'PLAYING') {
      this.mouseDown = false;
      this.pointerActive = false;
      this.pointerTarget = null;
    }
  }

  public setAutoFire(enabled: boolean): void {
    this.autoFire = enabled;
  }

  public startRun(profile: PilotProfile): void {
    soundEngine.unlock();
    this.highScore = profile.highScore;
    this.autoFire = profile.autoFire;
    this.score = 0;
    this.totalScoreEarned = 0;
    this.scoreSpentInShop = 0;
    this.combo = 1;
    this.maxCombo = 1;
    this.comboTimer = 0;
    this.wave = 1;
    this.waveKills = 0;
    this.waveTarget = 10;
    this.enemiesDestroyed = 0;
    this.bossesDefeated = 0;
    this.spawnTimer = 26;
    this.stationSpawnTimer = 480;
    this.bossSpawnedThisWave = false;
    this.hitStopTimer = 0;
    this.shake = 0;
    this.damageFlash = 0;
    this.novaFlash = 0;
    this.isChargingInArena = false;

    this.bullets = [];
    this.enemyBullets = [];
    this.enemies = [];
    this.beamHazards = [];
    this.specialHazards = [];
    this.playerBeams = [];
    this.stations = [];
    this.powerups = [];
    this.orbs = [];
    this.particles = [];
    this.rings = [];
    this.floatingTexts = [];
    this.bossTelegraphText = null;

    this.player = this.createPlayer(profile.selectedShip, profile.upgrades);
    this.player.y = ARENA_H + 95;
    this.player.invulnTimer = 95;
    this.launchIntroTimer = 78;
    this.spawnTimer = 85;
    this.shake = 5;
    this.screen = 'PLAYING';
    soundEngine.launchBoost();
    const mission = getMissionSpec(1);
    this.addRing(ARENA_W / 2, ARENA_H - 120, 140, '#38bdf8', 3);
    this.showBanner(mission.missionTitle.toUpperCase(), `${mission.sectorName} · ${mission.factionName}`, '#38bdf8');
    this.emitHud();
  }

  public isMultiplayerActive(): boolean {
    return this.mpEnabled;
  }

  public disableMultiplayer(): void {
    this.mpEnabled = false;
    this.mpClient = null;
    this.mpLocalPlayerId = null;
    this.mpLocalDowned = false;
    this.mpLocalReviveProgress = 0;
    this.mpReviveTargetId = null;
    this.mpRemotePlayers.clear();
    this.mpRemoteShots = [];
    this.mpEnemyTargets.clear();
    this.mpAsteroidPts.clear();
    this.mpTeamScore = 0;
  }

  public startMultiplayerRun(
    profile: PilotProfile,
    localPlayerId: string,
    client: MultiplayerClient,
    room: MpRoomSnapshot
  ): void {
    soundEngine.unlock();
    this.mpEnabled = true;
    this.mpClient = client;
    this.mpLocalPlayerId = localPlayerId;
    this.mpLocalDowned = false;
    this.mpLocalReviveProgress = 0;
    this.mpStateSendAccum = 0;
    this.mpReviveSendAccum = 0;
    this.mpReviveTargetId = null;
    this.mpRemotePlayers.clear();
    this.mpRemoteShots = [];
    this.mpEnemyTargets.clear();
    this.mpAsteroidPts.clear();

    this.highScore = profile.highScore;
    this.autoFire = profile.autoFire;
    this.score = 0;
    this.totalScoreEarned = 0;
    this.scoreSpentInShop = 0;
    this.mpTeamScore = room.teamScore;
    this.combo = 1;
    this.maxCombo = 1;
    this.comboTimer = 0;
    this.wave = room.wave;
    this.waveKills = room.waveKills;
    this.waveTarget = room.waveTarget;
    this.enemiesDestroyed = 0;
    this.bossesDefeated = 0;
    this.bossSpawnedThisWave = false;
    this.hitStopTimer = 0;
    this.shake = 5;
    this.damageFlash = 0;
    this.novaFlash = 0;
    this.isChargingInArena = false;

    this.bullets = [];
    this.enemyBullets = [];
    this.enemies = [];
    this.beamHazards = [];
    this.specialHazards = [];
    this.playerBeams = [];
    this.stations = [];
    this.powerups = [];
    this.orbs = [];
    this.particles = [];
    this.rings = [];
    this.floatingTexts = [];
    this.bossTelegraphText = room.bossTelegraph;

    const mySnap = room.players.find((pl) => pl.id === localPlayerId);
    this.player = this.createPlayer(profile.selectedShip, profile.upgrades);
    if (mySnap) {
      this.player.x = mySnap.x;
    }
    this.player.y = ARENA_H + 85;
    this.player.invulnTimer = 95;
    this.launchIntroTimer = 64;
    this.screen = 'PLAYING';
    this.syncMpEntities(room.players, room.enemies, room.stations);
    soundEngine.launchBoost();
    this.addRing(this.player.x, ARENA_H - 120, 140, '#38bdf8', 3);
    this.emitHud();
  }

  public applyMpState(room: MpRoomSnapshot): void {
    if (!this.mpEnabled) return;
    this.wave = room.wave;
    this.waveKills = room.waveKills;
    this.waveTarget = room.waveTarget;
    this.mpTeamScore = room.teamScore;
    this.bossTelegraphText = room.bossTelegraph;
    this.syncMpEntities(room.players, room.enemies, room.stations);

    if (room.phase === 'WAVE_SHOP') {
      this.beamHazards = [];
      this.specialHazards = [];
      this.enemyBullets = [];
      this.sweepRemainingOrbs();
      this.screen = 'WAVE_SHOP';
    } else if (room.phase === 'GAME_OVER') {
      this.beamHazards = [];
      this.specialHazards = [];
      this.screen = 'GAME_OVER';
    } else if (room.phase === 'PLAYING') {
      this.screen = 'PLAYING';
    }
    this.emitHud();
  }

  public applyMpTick(payload: MpTickPayload): void {
    if (!this.mpEnabled) return;
    this.wave = payload.wave;
    this.waveKills = payload.waveKills;
    this.waveTarget = payload.waveTarget;
    this.mpTeamScore = payload.teamScore;
    this.bossTelegraphText = payload.bossTelegraph;
    this.syncMpEntities(payload.players, payload.enemies, payload.stations);
  }

  public launchMpWave(room: MpRoomSnapshot): void {
    if (!this.mpEnabled) return;
    this.wave = room.wave;
    this.waveKills = room.waveKills;
    this.waveTarget = room.waveTarget;
    this.bossSpawnedThisWave = false;
    this.enemyBullets = [];
    this.beamHazards = [];
    this.specialHazards = [];
    this.playerBeams = [];
    this.stations = [];
    this.mpEnemyTargets.clear();
    this.mpAsteroidPts.clear();
    this.enemies = [];
    this.bossTelegraphText = null;
    this.isChargingInArena = false;

    const mySnap = room.players.find((pl) => pl.id === this.mpLocalPlayerId);
    if (this.mpLocalDowned && mySnap && mySnap.alive) {
      this.mpLocalDowned = false;
      this.mpLocalReviveProgress = 0;
      this.player.hp = mySnap.hp;
      this.player.shield = mySnap.shield;
      this.player.invulnTimer = 90;
    }
    if (this.player.shipId === 'valkyrie' && this.player.shield < this.player.maxShield) {
      this.player.shield += 1;
    }
    this.screen = 'PLAYING';
    this.syncMpEntities(room.players, room.enemies, room.stations);
    this.emitHud();
  }

  private createAsteroidPolygon(id: number, r: number): Array<{ x: number; y: number }> {
    const existing = this.mpAsteroidPts.get(id);
    if (existing) return existing;
    const verts = 10;
    const pts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < verts; i++) {
      const ang = (i / verts) * Math.PI * 2;
      const seed = Math.sin(id * 12.9898 + i * 78.233) * 43758.5453;
      const frac = seed - Math.floor(seed);
      const rad = r * (0.74 + frac * 0.36);
      pts.push({ x: Math.cos(ang) * rad, y: Math.sin(ang) * rad });
    }
    this.mpAsteroidPts.set(id, pts);
    return pts;
  }

  private syncMpEntities(
    players: MpPlayerSnapshot[],
    enemies: MpRoomSnapshot['enemies'],
    stations: MpStationSnapshot[]
  ): void {
    const aliveRemoteIds = new Set<string>();
    for (const pl of players) {
      if (pl.id === this.mpLocalPlayerId) {
        this.mpLocalReviveProgress = pl.reviveProgress;
        continue;
      }
      aliveRemoteIds.add(pl.id);
      const cur = this.mpRemotePlayers.get(pl.id);
      if (cur) {
        cur.name = pl.name;
        cur.color = pl.color;
        cur.shipId = pl.shipId;
        cur.targetX = pl.x;
        cur.targetY = pl.y;
        cur.targetTilt = pl.tilt;
        cur.dashing = pl.dashing;
        cur.hp = pl.hp;
        cur.maxHp = pl.maxHp;
        cur.shield = pl.shield;
        cur.maxShield = pl.maxShield;
        cur.alive = pl.alive;
        cur.reviveProgress = pl.reviveProgress;
      } else {
        this.mpRemotePlayers.set(pl.id, {
          id: pl.id,
          name: pl.name,
          color: pl.color,
          shipId: pl.shipId,
          x: pl.x,
          y: pl.y,
          targetX: pl.x,
          targetY: pl.y,
          tilt: pl.tilt,
          targetTilt: pl.tilt,
          dashing: pl.dashing,
          hp: pl.hp,
          maxHp: pl.maxHp,
          shield: pl.shield,
          maxShield: pl.maxShield,
          alive: pl.alive,
          reviveProgress: pl.reviveProgress,
        });
      }
    }
    for (const id of this.mpRemotePlayers.keys()) {
      if (!aliveRemoteIds.has(id)) {
        this.mpRemotePlayers.delete(id);
      }
    }

    // Sync mirrored enemies (keep local smoothed position)
    const activeEnemyIds = new Set<number>();
    const existingById = new Map<number, Enemy>();
    for (const e of this.enemies) existingById.set(e.id, e);

    const nextEnemies: Enemy[] = [];
    for (const snap of enemies) {
      activeEnemyIds.add(snap.id);
      this.mpEnemyTargets.set(snap.id, {
        x: snap.x,
        y: snap.y,
        rot: snap.rot,
        aimAngle: snap.aimAngle,
        hp: snap.hp,
        maxHp: snap.maxHp,
        chargeTimer: snap.chargeTimer,
        specialTelegraph: snap.specialTelegraph,
        freezeTimer: snap.freezeTimer,
        flash: snap.flash,
      });
      const existing = existingById.get(snap.id);
      if (existing) {
        existing.hp = snap.hp;
        existing.maxHp = snap.maxHp;
        existing.chargeTimer = snap.chargeTimer;
        existing.specialTelegraph = snap.specialTelegraph;
        existing.freezeTimer = snap.freezeTimer;
        existing.flash = Math.max(existing.flash, snap.flash);
        existing.aimAngle = snap.aimAngle;
        existing.hullColor = snap.hullColor;
        existing.accentColor = snap.accentColor;
        nextEnemies.push(existing);
      } else {
        if (snap.kind === 'boss') {
          soundEngine.bossWarning();
        }
        nextEnemies.push({
          id: snap.id,
          kind: snap.kind,
          x: snap.x,
          y: snap.y,
          baseX: snap.x,
          targetY: 0,
          vx: snap.vx,
          vy: snap.vy,
          r: snap.r,
          hp: snap.hp,
          maxHp: snap.maxHp,
          rot: snap.rot,
          rotSpeed: 0,
          phase: 0,
          fireTimer: 999,
          chargeTimer: snap.chargeTimer,
          aimAngle: snap.aimAngle,
          patternIdx: 0,
          specialTimer: 999,
          specialTelegraph: snap.specialTelegraph,
          freezeTimer: snap.freezeTimer,
          points: snap.points,
          flash: snap.flash,
          pts: snap.kind === 'asteroid' ? this.createAsteroidPolygon(snap.id, snap.r) : undefined,
          bossName: snap.bossName,
          bossId: snap.bossId,
          hullColor: snap.hullColor,
          accentColor: snap.accentColor,
        });
      }
    }
    this.enemies = nextEnemies;
    for (const id of this.mpEnemyTargets.keys()) {
      if (!activeEnemyIds.has(id)) {
        this.mpEnemyTargets.delete(id);
        this.mpAsteroidPts.delete(id);
      }
    }

    // Sync mirrored stations
    const existingStations = new Map<number, ChargingStation>();
    for (const st of this.stations) existingStations.set(st.id, st);
    const nextStations: ChargingStation[] = [];
    for (const snap of stations) {
      const existing = existingStations.get(snap.id);
      if (existing) {
        existing.x = snap.x;
        existing.y = snap.y;
        existing.stayTimer = snap.stayTimer;
        existing.dockedPlayerIds = snap.dockedPlayerIds;
        nextStations.push(existing);
      } else {
        this.addFloatingText(snap.x, 58, 'ORBITAL RECHARGE STATION INBOUND', '#22d3ee', 16);
        nextStations.push({
          id: snap.id,
          x: snap.x,
          y: snap.y,
          targetY: snap.targetY,
          r: snap.r,
          rot: 0,
          stayTimer: snap.stayTimer,
          pulse: 0,
          docked: false,
          dockedPlayerIds: snap.dockedPlayerIds,
          shieldProgress: 0,
          hullProgress: 0,
          soundTickAccum: 0,
        });
      }
    }
    this.stations = nextStations;
  }

  public spawnMpEnemyBullets(bullets: MpEnemyBulletSpawn[]): void {
    if (!this.mpEnabled) return;
    for (const b of bullets) {
      this.enemyBullets.push({
        x: b.x,
        y: b.y,
        vx: b.vx,
        vy: b.vy,
        r: b.r,
        color: b.color,
        isRail: b.isRail,
      });
    }
  }

  public spawnMpBossBeams(beams: MpBeamSpawn[]): void {
    if (!this.mpEnabled) return;
    if (beams.some((b) => b.active > 0)) {
      soundEngine.laserBeam();
    } else if (beams.some((b) => b.telegraph > 0)) {
      soundEngine.specialTelegraph();
    }
    for (const b of beams) {
      this.beamHazards.push({
        x: b.x,
        y: b.y,
        angle: b.angle,
        width: b.width,
        length: b.length,
        telegraph: b.telegraph,
        active: b.active,
        color: b.color,
        hitCooldown: 0,
      });
    }
  }

  public spawnMpSpecialHazards(hazards: MpSpecialHazardSpawn[]): void {
    if (!this.mpEnabled) return;
    if (hazards.some((h) => h.kind === 'cryo_bomb')) soundEngine.cryoBurst();
    else soundEngine.mineDeploy();
    for (const h of hazards) {
      this.specialHazards.push({
        kind: h.kind,
        x: h.x,
        y: h.y,
        vx: h.vx,
        vy: h.vy,
        r: h.r,
        timer: h.timer,
        pulse: Math.random() * Math.PI,
        color: h.color,
      });
    }
  }

  public handleMpEnemyDestroyed(
    evt: Extract<ServerToClientMessage, { type: 'room:enemy_destroyed' }>
  ): void {
    if (!this.mpEnabled) return;
    const idx = this.enemies.findIndex((e) => e.id === evt.id);
    if (idx !== -1) this.enemies.splice(idx, 1);
    this.mpEnemyTargets.delete(evt.id);
    this.mpAsteroidPts.delete(evt.id);

    const isBoss = evt.kind === 'boss';
    soundEngine.explosion(isBoss ? 'boss' : evt.kind === 'cruiser' ? 'medium' : 'small');
    this.shake = Math.max(this.shake, isBoss ? 24 : evt.kind === 'cruiser' ? 10 : 4);
    if (isBoss) this.hitStopTimer = 4;

    this.addExplosion(
      evt.x,
      evt.y,
      evt.color,
      isBoss ? '#f59e0b' : '#fef3c7',
      isBoss ? 80 : evt.kind === 'cruiser' ? 32 : 16,
      isBoss ? 2.6 : 1.05
    );

    const isLocalKill = evt.byPlayerId === this.mpLocalPlayerId;
    if (isLocalKill) {
      const gained = Math.round(evt.points * this.combo);
      this.addScore(gained);
      this.combo = Math.min(10, this.combo + 1);
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.comboTimer = 155;
      this.enemiesDestroyed += 1;
      const novaGain = (isBoss ? 45 : evt.kind === 'cruiser' ? 16 : 7) * this.player.novaMult;
      this.player.novaCharge = Math.min(100, this.player.novaCharge + novaGain);
      this.addFloatingText(
        evt.x,
        evt.y - 12,
        `+${gained}${this.combo >= 3 ? ` x${this.combo}` : ''}`,
        isBoss ? '#fbbf24' : '#f8fafc',
        isBoss ? 24 : 14
      );
      this.dropLoot(evt.x, evt.y, isBoss ? 280 : evt.kind === 'cruiser' ? 85 : 30, isBoss || evt.kind === 'cruiser');
    } else {
      // Teammate kill: grant modest assist credit + nova charge
      const assist = Math.round(evt.points * 0.35);
      this.addScore(assist);
      this.player.novaCharge = Math.min(100, this.player.novaCharge + (isBoss ? 28 : 3) * this.player.novaMult);
      this.addFloatingText(evt.x, evt.y - 12, `+${assist} ASSIST`, '#94a3b8', isBoss ? 20 : 12);
      if (isBoss) {
        this.dropLoot(evt.x, evt.y, 180, true);
      }
    }

    if (isBoss) {
      this.bossesDefeated += 1;
      this.beamHazards = [];
      this.specialHazards = [];
      this.enemyBullets = [];
      this.bossTelegraphText = null;
      this.sweepRemainingOrbs();
      soundEngine.waveClear();
    }
    this.emitHud();
  }

  public handleMpSpecialFx(evt: Extract<ServerToClientMessage, { type: 'room:special_fx' }>): void {
    if (!this.mpEnabled) return;
    if (evt.playerId === this.mpLocalPlayerId) return;
    this.addRing(evt.x, evt.y, 440, evt.color, 4);
    this.addFloatingText(evt.x, evt.y - 34, `${evt.name.toUpperCase()}!`, evt.color, 18);
    soundEngine.novaPulse();
    if (evt.specialId === 'orbital_beam') {
      this.playerBeams.push({
        x: evt.x,
        y: evt.y - 20,
        width: 58,
        life: 36,
        maxLife: 36,
        tickAccum: 999, // visual only for ally beam
        color: evt.color,
      });
    }
  }

  public handleMpRevived(evt: Extract<ServerToClientMessage, { type: 'room:revived' }>): void {
    if (!this.mpEnabled) return;
    soundEngine.chargeComplete();
    this.addRing(evt.x, evt.y, 92, '#10b981', 3.5);
    this.addFloatingText(evt.x, evt.y - 30, 'SQUADRON REVIVED!', '#10b981', 18);
    if (evt.targetId === this.mpLocalPlayerId) {
      this.mpLocalDowned = false;
      this.mpLocalReviveProgress = 0;
      this.player.hp = Math.max(2, Math.ceil(this.player.maxHp * 0.45));
      this.player.shield = Math.min(this.player.maxShield, 1);
      this.player.invulnTimer = 110;
      this.sendMpPlayerStateNow();
    }
    this.emitHud();
  }

  public addRemoteShots(playerId: string, shots: MpPlayerShot[]): void {
    if (!this.mpEnabled || playerId === this.mpLocalPlayerId) return;
    for (const s of shots) {
      this.mpRemoteShots.push({
        ...s,
        life: 90,
      });
    }
  }

  public showMpBanner(title: string, subtitle: string, color: string): void {
    this.showBanner(title, subtitle, color);
  }

  private sendMpPlayerStateNow(): void {
    if (!this.mpEnabled || !this.mpClient) return;
    const p = this.player;
    this.mpClient.sendPlayerState({
      x: p.x,
      y: p.y,
      tilt: p.tilt,
      dashing: p.dashTimer > 0,
      hp: this.mpLocalDowned ? 0 : p.hp,
      maxHp: p.maxHp,
      shield: this.mpLocalDowned ? 0 : p.shield,
      maxShield: p.maxShield,
      alive: !this.mpLocalDowned && p.hp > 0,
      score: Math.floor(this.score),
    });
  }

  /**
   * Called from the Between-Wave Shop when the player spends accumulated run score
   * to purchase a permanent upgrade (persisted in localStorage by App.tsx).
   */
  public purchasePermanentUpgrade(
    key: UpgradeKey,
    cost: number,
    updatedUpgrades: PermanentUpgrades
  ): boolean {
    if (this.score < cost) return false;
    this.score -= cost;
    this.scoreSpentInShop += cost;

    const p = this.player;
    const spec = SHIP_SPECS[p.shipId];

    // Recompute live stats from permanent upgrades
    p.baseDamage = spec.damage * (1 + updatedUpgrades.weapon * 0.18);
    p.baseSpeed = spec.baseSpeed * (1 + updatedUpgrades.speed * 0.1);
    p.dashMaxCooldown = Math.max(24, Math.round(spec.dashCooldown * (1 - updatedUpgrades.dash * 0.1)));

    const newMaxHp = spec.baseHp + updatedUpgrades.hull;
    if (key === 'hull' && newMaxHp > p.maxHp) {
      p.maxHp = newMaxHp;
      p.hp = Math.min(p.maxHp, p.hp + 1);
    } else {
      p.maxHp = newMaxHp;
    }

    const newMaxShield = spec.baseShield + updatedUpgrades.shield;
    if (key === 'shield' && newMaxShield > p.maxShield) {
      p.maxShield = newMaxShield;
      p.shield = Math.min(p.maxShield, p.shield + 1);
    } else {
      p.maxShield = newMaxShield;
    }

    soundEngine.purchase();
    this.emitHud();
    return true;
  }

  /**
   * Called from the Between-Wave Shop to buy run-scoped tactical equipment or repairs.
   */
  public purchaseTacticalModule(moduleId: TacticalModuleId, cost: number): boolean {
    if (this.score < cost) return false;
    const p = this.player;

    if (moduleId === 'wingman_drone') {
      if (p.droneCount >= 2) return false;
      p.droneCount += 1;
    } else if (moduleId === 'homing_missiles') {
      if (p.homingLevel >= 3) return false;
      p.homingLevel += 1;
    } else if (moduleId === 'hull_repair') {
      if (p.hp >= p.maxHp) return false;
      p.hp = Math.min(p.maxHp, p.hp + 2);
    } else if (moduleId === 'shield_refill') {
      if (p.shield >= p.maxShield) return false;
      p.shield = p.maxShield;
    }

    this.score -= cost;
    this.scoreSpentInShop += cost;
    soundEngine.purchase();
    this.emitHud();
    return true;
  }

  public refillAtStation(target: 'reactor' | 'shield' | 'hull' | 'all'): void {
    const p = this.player;
    if (target === 'reactor' || target === 'all') {
      p.energy = 100;
      p.novaCharge = Math.min(100, Math.max(p.novaCharge, 60));
    }
    if (target === 'shield' || target === 'all') {
      p.shield = p.maxShield;
    }
    if (target === 'hull' || target === 'all') {
      p.hp = p.maxHp;
    }
    soundEngine.chargeComplete();
    this.emitHud();
  }

  public launchNextWave(): void {
    this.wave += 1;
    this.waveKills = 0;
    this.waveTarget = 10 + this.wave * 3;
    this.bossSpawnedThisWave = false;
    this.spawnTimer = 34;
    this.stationSpawnTimer = 420;
    this.enemyBullets = [];
    this.beamHazards = [];
    this.specialHazards = [];
    this.playerBeams = [];
    this.stations = [];
    this.bossTelegraphText = null;
    this.isChargingInArena = false;
    // Chronos Valkyrie auto-regenerates 1 shield pip entering each wave
    if (this.player.shipId === 'valkyrie' && this.player.shield < this.player.maxShield) {
      this.player.shield += 1;
    }
    this.screen = 'PLAYING';
    const mission = getMissionSpec(this.wave);
    this.showBanner(
      mission.missionTitle.toUpperCase(),
      `${mission.sectorName} · ${mission.factionName}`,
      mission.enemyAccentColor
    );
    this.emitHud();
  }

  public triggerDash(): void {
    if (this.screen !== 'PLAYING' || this.mpLocalDowned) return;
    const p = this.player;
    if (p.dashCooldown > 0) return;

    let mx = 0;
    let my = 0;
    if (this.keys['ArrowLeft'] || this.keys['KeyA']) mx -= 1;
    if (this.keys['ArrowRight'] || this.keys['KeyD']) mx += 1;
    if (this.keys['ArrowUp'] || this.keys['KeyW']) my -= 1;
    if (this.keys['ArrowDown'] || this.keys['KeyS']) my += 1;

    if (mx === 0 && my === 0) {
      my = -1;
    } else {
      const len = Math.hypot(mx, my);
      mx /= len;
      my /= len;
    }

    p.dashTimer = 12;
    p.dashCooldown = p.dashMaxCooldown;
    p.vx = mx * 16;
    p.vy = my * 16;
    soundEngine.dash();
    this.addRing(p.x, p.y, 44, '#38bdf8', 3);
    this.emitHud();
  }

  public triggerNova(): void {
    if (this.screen !== 'PLAYING' || this.mpLocalDowned) return;
    const p = this.player;
    if (p.novaCharge < 100) return;

    const mission = getMissionSpec(this.wave);
    const specialId = mission.playerSpecialId;

    p.novaCharge = 0;
    p.invulnTimer = Math.max(p.invulnTimer, 48);
    this.novaFlash = 0.42;
    this.shake = Math.max(this.shake, 18);
    this.hitStopTimer = 3;
    soundEngine.novaPulse();

    this.addRing(p.x, p.y, 520, '#38bdf8', 5);
    this.addRing(p.x, p.y, 380, '#f59e0b', 3);
    this.addFloatingText(p.x, p.y - 36, `${mission.playerSpecialName.toUpperCase()}!`, '#38bdf8', 22);

    const clearedBullets = this.enemyBullets.length;
    for (const eb of this.enemyBullets) {
      this.spawnSparks(eb.x, eb.y, '#38bdf8', 4);
    }
    this.enemyBullets = [];
    this.specialHazards = [];
    if (clearedBullets > 0) {
      this.addScore(clearedBullets * 20);
    }

    if (specialId === 'rail_salvo') {
      soundEngine.laserBeam();
      for (let i = -3; i <= 3; i++) {
        const angle = -Math.PI / 2 + i * 0.14;
        this.bullets.push({
          x: p.x + i * 10,
          y: p.y - 18,
          vx: Math.cos(angle) * 19,
          vy: Math.sin(angle) * 19,
          dmg: p.baseDamage * 4.5,
          color: '#fb7185',
          length: 44,
          width: 5,
          pierceLeft: 6,
          hitIds: new Set(),
        });
      }
    } else if (specialId === 'cryo_stasis') {
      soundEngine.cryoBurst();
      this.addRing(p.x, p.y, 640, '#67e8f9', 4);
      for (const e of this.enemies) {
        e.freezeTimer = 210;
      }
    } else if (specialId === 'orbital_beam') {
      soundEngine.laserBeam();
      this.playerBeams.push({
        x: p.x,
        y: p.y - 20,
        width: 72,
        life: 44,
        maxLife: 44,
        tickAccum: 0,
        color: '#fbbf24',
      });
    } else if (specialId === 'cluster_barrage') {
      soundEngine.missile();
      for (let i = 0; i < 12; i++) {
        const ang = -Math.PI / 2 + ((i - 5.5) / 5.5) * 1.15;
        this.bullets.push({
          x: p.x + Math.cos(ang) * 14,
          y: p.y - 10,
          vx: Math.cos(ang) * 5.2,
          vy: Math.sin(ang) * 5.2,
          dmg: p.baseDamage * 2.5,
          color: '#a78bfa',
          length: 14,
          width: 4.5,
          pierceLeft: 1,
          hitIds: new Set(),
          isMissile: true,
          missileLife: 190,
        });
      }
    } else if (specialId === 'singularity_overdrive') {
      soundEngine.laserBeam();
      p.rapidTimer = Math.max(p.rapidTimer, 270);
      this.addRing(p.x, p.y, 680, '#a855f7', 5);
    }

    if (this.mpEnabled && this.mpClient) {
      this.mpClient.sendPlayerSpecial(
        specialId,
        mission.playerSpecialName,
        specialId === 'cryo_stasis' ? '#67e8f9' : specialId === 'singularity_overdrive' ? '#a855f7' : '#38bdf8',
        p.x,
        p.y
      );
      for (const e of this.enemies) {
        e.flash = 8;
        this.spawnSparks(e.x, e.y, specialId === 'cryo_stasis' ? '#67e8f9' : '#38bdf8', 8);
      }
    } else {
      const regularDmg =
        specialId === 'cryo_stasis'
          ? 14
          : specialId === 'singularity_overdrive'
            ? 28
            : 18;
      const bossPct = specialId === 'singularity_overdrive' ? 0.24 : 0.16;

      for (let i = this.enemies.length - 1; i >= 0; i--) {
        const e = this.enemies[i];
        const dmg = e.kind === 'boss' ? Math.max(18, e.maxHp * bossPct) : regularDmg;
        e.hp -= dmg;
        e.flash = 8;
        this.spawnSparks(e.x, e.y, specialId === 'cryo_stasis' ? '#67e8f9' : '#38bdf8', 10);
        if (e.hp <= 0) {
          this.handleEnemyDestroyed(i);
        }
      }
    }

    this.emitHud();
  }

  private addScore(amount: number): void {
    this.score += amount;
    this.totalScoreEarned += amount;
  }

  public getHudSnapshot(): HudSnapshot {
    const mission = getMissionSpec(this.wave);
    const boss = this.enemies.find((e) => e.kind === 'boss');
    const bossInfo: BossHudInfo | null = boss
      ? {
          name: boss.bossName || mission.bossName,
          hp: Math.max(0, Math.ceil(boss.hp)),
          maxHp: boss.maxHp,
          phase: boss.hp <= boss.maxHp * 0.5 ? 2 : 1,
        }
      : null;

    return {
      score: Math.floor(this.score),
      totalScoreEarned: Math.floor(this.totalScoreEarned),
      highScore: Math.max(this.highScore, Math.floor(this.totalScoreEarned)),
      wave: this.wave,
      waveKills: this.waveKills,
      waveTarget: this.waveTarget,
      combo: this.combo,
      maxCombo: this.maxCombo,
      hp: this.player.hp,
      maxHp: this.player.maxHp,
      shield: this.player.shield,
      maxShield: this.player.maxShield,
      energy: Math.round(this.player.energy),
      isChargingInArena: this.isChargingInArena,
      dashReadyRatio: Math.max(0, Math.min(1, 1 - this.player.dashCooldown / this.player.dashMaxCooldown)),
      novaCharge: Math.min(100, Math.floor(this.player.novaCharge)),
      tripleSeconds: Math.max(0, this.player.tripleTimer / 60),
      rapidSeconds: Math.max(0, this.player.rapidTimer / 60),
      droneCount: this.player.droneCount,
      homingLevel: this.player.homingLevel,
      boss: bossInfo,
      enemiesDestroyed: this.enemiesDestroyed,
      bossesDefeated: this.bossesDefeated,
      missionCode: mission.missionCode,
      missionTitle: mission.missionTitle,
      sectorName: mission.sectorName,
      factionName: mission.factionName,
      bossSpecialName: mission.bossSpecialName,
      bossTelegraph: this.bossTelegraphText,
      playerSpecialName: mission.playerSpecialName,
      playerSpecialDesc: mission.playerSpecialDesc,
    };
  }

  private emitHud(): void {
    this.callbacks.onHudUpdate(this.getHudSnapshot());
  }

  private showBanner(title: string, subtitle: string, color: string): void {
    this.bannerText = { title, subtitle, color, life: 130, maxLife: 130 };
  }

  // --- INPUT BINDINGS ---
  private handleKeyDown = (e: KeyboardEvent): void => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      if (this.screen === 'PLAYING') {
        e.preventDefault();
      }
    }
    soundEngine.unlock();
    this.keys[e.code] = true;

    if (e.code === 'KeyM') {
      this.callbacks.onMuteToggleRequested();
      return;
    }

    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (this.screen === 'PLAYING' || this.screen === 'PAUSED') {
        this.callbacks.onPauseToggleRequested();
      }
      return;
    }

    if (this.screen !== 'PLAYING') return;

    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      this.triggerDash();
    } else if (e.code === 'KeyE' || e.code === 'KeyQ') {
      this.triggerNova();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys[e.code] = false;
  };

  private toArenaCoords(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * ARENA_W;
    const y = ((clientY - rect.top) / rect.height) * ARENA_H;
    return {
      x: Math.max(22, Math.min(ARENA_W - 22, x)),
      y: Math.max(28, Math.min(ARENA_H - 28, y)),
    };
  }

  private handlePointerDown = (e: PointerEvent): void => {
    if (this.screen !== 'PLAYING') return;
    soundEngine.unlock();
    if (e.button === 2) {
      e.preventDefault();
      this.triggerDash();
      return;
    }
    this.mouseDown = true;
    if (e.pointerType === 'touch') {
      this.pointerActive = true;
      const pt = this.toArenaCoords(e.clientX, e.clientY);
      this.pointerTarget = { x: pt.x, y: Math.max(40, pt.y - 45) };
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.screen !== 'PLAYING') return;
    if (this.pointerActive && e.pointerType === 'touch') {
      const pt = this.toArenaCoords(e.clientX, e.clientY);
      this.pointerTarget = { x: pt.x, y: Math.max(40, pt.y - 45) };
    }
  };

  private handlePointerUp = (): void => {
    this.mouseDown = false;
    this.pointerActive = false;
    this.pointerTarget = null;
  };

  private handleContextMenu = (e: MouseEvent): void => {
    if (this.screen === 'PLAYING') {
      e.preventDefault();
    }
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('pointerup', this.handlePointerUp);
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    this.canvas.addEventListener('pointermove', this.handlePointerMove);
    this.canvas.addEventListener('contextmenu', this.handleContextMenu);
  }

  public destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('pointerup', this.handlePointerUp);
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('contextmenu', this.handleContextMenu);
  }

  // --- EFFECTS ---
  private addFloatingText(x: number, y: number, text: string, color: string, size = 14): void {
    this.floatingTexts.push({ x, y, text, color, size, life: 54, maxLife: 54 });
  }

  private addRing(x: number, y: number, maxR: number, color: string, lineWidth = 2.5): void {
    this.rings.push({ x, y, r: 8, maxR, color, lineWidth, life: 24, maxLife: 24 });
  }

  private spawnSparks(x: number, y: number, color: string, count = 8): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = Math.random() * 3.8 + 0.8;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: Math.random() * 2.5 + 1.2,
        life: Math.random() * 14 + 8,
        maxLife: 22,
        color,
        drag: 0.94,
      });
    }
  }

  private addExplosion(x: number, y: number, primary: string, secondary: string, count = 22, scale = 1): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (Math.random() * 5.2 + 1.0) * scale;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: (Math.random() * 3.8 + 1.6) * Math.min(1.5, scale),
        life: (Math.random() * 26 + 14) * Math.min(1.4, scale),
        maxLife: 40 * Math.min(1.4, scale),
        color: i % 3 === 0 ? secondary : primary,
        drag: 0.96,
      });
    }
    this.addRing(x, y, 36 * scale, primary, 2.5);
  }

  // --- ENEMY SPAWNING ---
  private spawnAsteroid(x?: number, y?: number, radius?: number): void {
    const mission = getMissionSpec(this.wave);
    const r = radius ?? Math.random() * 18 + 18;
    const verts = 10;
    const pts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < verts; i++) {
      const ang = (i / verts) * Math.PI * 2;
      const rad = r * (0.74 + Math.random() * 0.36);
      pts.push({ x: Math.cos(ang) * rad, y: Math.sin(ang) * rad });
    }
    const hp = Math.max(2, Math.ceil((r / 9) * (1 + this.wave * 0.12)));
    this.enemies.push({
      id: this.nextEnemyId++,
      kind: 'asteroid',
      x: x ?? Math.random() * (ARENA_W - r * 2 - 20) + r + 10,
      y: y ?? -r - 20,
      baseX: 0,
      targetY: 0,
      vx: (Math.random() - 0.5) * 1.4,
      vy: Math.random() * 1.7 + 1.4 + this.wave * 0.1,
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
      points: 35,
      flash: 0,
      pts,
      hullColor: this.wave === 3 ? '#164e63' : '#1e293b',
      accentColor: mission.enemyAccentColor,
    });
  }

  private spawnEnemy(): void {
    const mission = getMissionSpec(this.wave);
    const mix = mission.enemyMix;
    const roll = Math.random();
    let kind: EnemyKind = 'scout';
    let acc = mix.asteroid;
    if (roll < acc) {
      kind = 'asteroid';
    } else if (roll < (acc += mix.scout)) {
      kind = 'scout';
    } else if (roll < (acc += mix.interceptor)) {
      kind = 'interceptor';
    } else if (roll < (acc += mix.sniper)) {
      kind = 'sniper';
    } else {
      kind = 'cruiser';
    }

    if (kind === 'asteroid') {
      this.spawnAsteroid();
      return;
    }

    if (kind === 'scout') {
      const hp = 2.4 + this.wave * 0.5;
      this.enemies.push({
        id: this.nextEnemyId++,
        kind: 'scout',
        x: Math.random() * (ARENA_W - 80) + 40,
        y: -30,
        baseX: 0,
        targetY: 0,
        vx: (Math.random() - 0.5) * 0.8,
        vy: 2.45 + this.wave * 0.12,
        r: 18,
        hp,
        maxHp: hp,
        rot: 0,
        rotSpeed: 0,
        phase: 0,
        fireTimer: 45 + Math.random() * 35,
        chargeTimer: 0,
        aimAngle: Math.PI / 2,
        patternIdx: 0,
        specialTimer: 999,
        specialTelegraph: 0,
        freezeTimer: 0,
        points: 55 + this.wave * 6,
        flash: 0,
        hullColor: mission.enemyHullColor,
        accentColor: mission.enemyAccentColor,
      });
    } else if (kind === 'interceptor') {
      const startX = Math.random() * (ARENA_W - 180) + 90;
      const hp = 2.7 + this.wave * 0.5;
      this.enemies.push({
        id: this.nextEnemyId++,
        kind: 'interceptor',
        x: startX,
        y: -30,
        baseX: startX,
        targetY: 0,
        vx: 0,
        vy: 2.3 + this.wave * 0.1,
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
        points: 75 + this.wave * 8,
        flash: 0,
        hullColor: mission.enemyHullColor,
        accentColor: mission.enemyAccentColor,
      });
    } else if (kind === 'sniper') {
      const hp = 4 + this.wave * 0.75;
      this.enemies.push({
        id: this.nextEnemyId++,
        kind: 'sniper',
        x: Math.random() * (ARENA_W - 120) + 60,
        y: -35,
        baseX: 0,
        targetY: 110 + Math.random() * 140,
        vx: 0,
        vy: 2.8,
        r: 20,
        hp,
        maxHp: hp,
        rot: 0,
        rotSpeed: 0,
        phase: 0,
        fireTimer: 70,
        chargeTimer: 0,
        aimAngle: Math.PI / 2,
        patternIdx: 0,
        specialTimer: 999,
        specialTelegraph: 0,
        freezeTimer: 0,
        points: 115 + this.wave * 10,
        flash: 0,
        hullColor: mission.enemyHullColor,
        accentColor: mission.enemyAccentColor,
      });
    } else if (kind === 'cruiser') {
      const hp = 9 + this.wave * 2.2;
      this.enemies.push({
        id: this.nextEnemyId++,
        kind: 'cruiser',
        x: Math.random() * (ARENA_W - 140) + 70,
        y: -48,
        baseX: 0,
        targetY: 0,
        vx: (Math.random() > 0.5 ? 1 : -1) * 0.95,
        vy: 1.05 + this.wave * 0.05,
        r: 30,
        hp,
        maxHp: hp,
        rot: 0,
        rotSpeed: 0,
        phase: 0,
        fireTimer: 65,
        chargeTimer: 0,
        aimAngle: Math.PI / 2,
        patternIdx: 0,
        specialTimer: 999,
        specialTelegraph: 0,
        freezeTimer: 0,
        points: 185 + this.wave * 15,
        flash: 0,
        hullColor: mission.enemyHullColor,
        accentColor: mission.enemyAccentColor,
      });
    }
  }

  private spawnBoss(): void {
    const mission = getMissionSpec(this.wave);
    soundEngine.bossWarning();
    const hp = Math.round(72 + this.wave * 44);
    this.bossTelegraphText = null;
    this.showBanner(mission.bossName, `SPECIAL THREAT: ${mission.bossSpecialName.toUpperCase()}`, '#ef4444');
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
      points: 650 * this.wave,
      flash: 0,
      bossName: mission.bossName,
      bossId: mission.bossId,
      hullColor: mission.enemyHullColor,
      accentColor: mission.enemyAccentColor,
    });
    this.emitHud();
  }

  private triggerBossSpecial(boss: Enemy, mission: MissionSpec): void {
    const p = this.player;
    const specId = mission.bossSpecialId;
    this.bossTelegraphText = null;

    if (specId === 'thermal_cutter') {
      soundEngine.laserBeam();
      for (const offset of [-0.28, 0.28]) {
        this.beamHazards.push({
          x: boss.x + (offset < 0 ? -34 : 34),
          y: boss.y + 30,
          angle: Math.PI / 2 + offset,
          width: 24,
          length: 920,
          telegraph: 0,
          active: 38,
          color: '#f59e0b',
          hitCooldown: 0,
        });
      }
      for (let k = -2; k <= 2; k++) {
        const ang = Math.PI / 2 + k * 0.22;
        this.enemyBullets.push({
          x: boss.x,
          y: boss.y + 28,
          vx: Math.cos(ang) * 4.5,
          vy: Math.sin(ang) * 4.5,
          r: 6,
          color: '#fbbf24',
        });
      }
    } else if (specId === 'rail_crossfire') {
      soundEngine.laserBeam();
      const baseAng = Math.atan2(p.y - boss.y, p.x - boss.x);
      for (const ox of [-46, 46]) {
        const ang = Math.atan2(p.y - (boss.y + 24), p.x - (boss.x + ox));
        this.beamHazards.push({
          x: boss.x + ox,
          y: boss.y + 24,
          angle: ang,
          width: 18,
          length: 950,
          telegraph: 0,
          active: 26,
          color: '#fb7185',
          hitCooldown: 0,
        });
        this.enemyBullets.push({
          x: boss.x + ox,
          y: boss.y + 24,
          vx: Math.cos(baseAng) * 9.5,
          vy: Math.sin(baseAng) * 9.5,
          r: 6,
          color: '#fb7185',
          isRail: true,
        });
      }
    } else if (specId === 'cryo_shatter') {
      soundEngine.cryoBurst();
      for (const ox of [-44, 44]) {
        this.specialHazards.push({
          kind: 'cryo_bomb',
          x: boss.x + ox,
          y: boss.y + 24,
          vx: (p.x - (boss.x + ox)) * 0.006,
          vy: 3.1,
          r: 15,
          timer: 68,
          pulse: 0,
          color: '#67e8f9',
        });
      }
    } else if (specId === 'solar_beam') {
      soundEngine.laserBeam();
      for (const laneX of [p.x, Math.max(80, Math.min(ARENA_W - 80, boss.x))]) {
        this.beamHazards.push({
          x: laneX,
          y: 0,
          angle: Math.PI / 2,
          width: 58,
          length: ARENA_H + 40,
          telegraph: 0,
          active: 44,
          color: '#fde047',
          hitCooldown: 0,
        });
      }
    } else if (specId === 'void_mines') {
      soundEngine.mineDeploy();
      for (let m = 0; m < 4; m++) {
        const tx = 95 + m * ((ARENA_W - 190) / 3) + (Math.random() - 0.5) * 32;
        this.specialHazards.push({
          kind: 'void_mine',
          x: boss.x,
          y: boss.y + 20,
          vx: (tx - boss.x) / 28,
          vy: (2.8 + Math.random() * 2.2),
          r: 16,
          timer: 195,
          pulse: m * 1.4,
          color: '#a78bfa',
        });
      }
    } else {
      soundEngine.laserBeam();
      for (let k = 0; k < 14; k++) {
        const ang = this.globalTime * 0.1 + (k / 14) * Math.PI * 2;
        this.enemyBullets.push({
          x: boss.x,
          y: boss.y + 12,
          vx: Math.cos(ang) * 4.7,
          vy: Math.sin(ang) * 4.7,
          r: 6,
          color: '#38bdf8',
        });
      }
      this.beamHazards.push({
        x: boss.x,
        y: boss.y + 24,
        angle: Math.atan2(p.y - boss.y, p.x - boss.x),
        width: 34,
        length: 920,
        telegraph: 0,
        active: 34,
        color: '#a855f7',
        hitCooldown: 0,
      });
    }
  }

  private dropLoot(x: number, y: number, orbValue: number, guaranteedPowerup = false): void {
    // Magnetic bonus score shards
    const pieces = Math.min(5, Math.max(1, Math.ceil(orbValue / 40)));
    const perPiece = Math.max(20, Math.round(orbValue / pieces));
    for (let i = 0; i < pieces; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = Math.random() * 2.2 + 0.6;
      this.orbs.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 0.5,
        value: perPiece,
        life: 480,
      });
    }

    if (!guaranteedPowerup && Math.random() > 0.16) return;
    const needHeal = this.player.hp < this.player.maxHp;
    const roll = Math.random();
    let kind: PowerupKind = 'triple';
    if (needHeal && roll < 0.24) kind = 'heal';
    else if (roll < 0.52) kind = 'triple';
    else if (roll < 0.78) kind = 'rapid';
    else kind = 'shield';

    this.powerups.push({
      x,
      y,
      vy: 1.75,
      r: 14,
      kind,
      pulse: 0,
    });
  }

  private damagePlayer(): void {
    const p = this.player;
    if (p.invulnTimer > 0 || p.dashTimer > 0 || this.mpLocalDowned) return;

    this.shake = Math.max(this.shake, 14);
    this.damageFlash = 0.36;
    this.combo = 1;
    p.invulnTimer = 68;

    if (p.shield > 0) {
      p.shield -= 1;
      soundEngine.playerHit(true);
      this.addExplosion(p.x, p.y, '#38bdf8', '#e0f2fe', 20, 1.25);
      this.addFloatingText(p.x, p.y - 28, 'SHIELD ABSORBED', '#38bdf8', 15);
    } else {
      p.hp -= 1;
      soundEngine.playerHit(false);
      this.addExplosion(p.x, p.y, '#ef4444', '#f59e0b', 24, 1.35);
      this.addFloatingText(p.x, p.y - 28, 'HULL BREACH', '#ef4444', 16);

      if (p.hp <= 0) {
        soundEngine.explosion('boss');
        this.addExplosion(p.x, p.y, '#f59e0b', '#ef4444', 65, 2.3);
        if (this.mpEnabled) {
          this.mpLocalDowned = true;
          this.mpLocalReviveProgress = 0;
          this.isChargingInArena = false;
          this.addFloatingText(p.x, p.y - 40, 'SOS BEACON ACTIVE', '#f59e0b', 18);
          this.sendMpPlayerStateNow();
          this.emitHud();
          return;
        }
        this.screen = 'GAME_OVER';
        const totalEarned = Math.floor(this.totalScoreEarned);
        const isNewBest = totalEarned > this.highScore;
        const summary: RunSummary = {
          score: Math.floor(this.score),
          totalScoreEarned: totalEarned,
          highScore: Math.max(this.highScore, totalEarned),
          isNewBest,
          waveReached: this.wave,
          enemiesDestroyed: this.enemiesDestroyed,
          bossesDefeated: this.bossesDefeated,
          scoreSpentInShop: Math.floor(this.scoreSpentInShop),
          maxCombo: this.maxCombo,
          shipUsed: this.player.shipId,
        };
        this.emitHud();
        this.callbacks.onGameOver(summary);
        return;
      }
    }
    this.emitHud();
  }

  private handleEnemyDestroyed(enemyIndex: number): void {
    const e = this.enemies[enemyIndex];
    if (!e) return;

    const isBoss = e.kind === 'boss';
    soundEngine.explosion(isBoss ? 'boss' : e.kind === 'cruiser' ? 'medium' : 'small');
    this.shake = Math.max(this.shake, isBoss ? 24 : e.kind === 'cruiser' ? 10 : 4.5);
    if (isBoss) {
      this.hitStopTimer = 5;
    } else if (e.kind === 'cruiser') {
      this.hitStopTimer = 2;
    }

    const colorA =
      e.kind === 'asteroid' ? '#f59e0b' : isBoss ? '#ef4444' : e.kind === 'cruiser' ? '#f59e0b' : '#38bdf8';
    const colorB = isBoss ? '#f59e0b' : '#fef3c7';
    this.addExplosion(e.x, e.y, colorA, colorB, isBoss ? 80 : e.kind === 'cruiser' ? 32 : 18, isBoss ? 2.6 : 1.1);

    const gained = Math.round(e.points * this.combo);
    this.addScore(gained);
    this.combo = Math.min(10, this.combo + 1);
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.comboTimer = 155;
    this.enemiesDestroyed += 1;

    const novaGain = (isBoss ? 45 : e.kind === 'cruiser' ? 16 : 7) * this.player.novaMult;
    this.player.novaCharge = Math.min(100, this.player.novaCharge + novaGain);

    this.addFloatingText(
      e.x,
      e.y - 12,
      `+${gained}${this.combo >= 3 ? ` x${this.combo}` : ''}`,
      isBoss ? '#fbbf24' : '#f8fafc',
      isBoss ? 24 : 14
    );

    if (e.kind === 'asteroid' && e.r > 27) {
      this.spawnAsteroid(e.x - 14, e.y, e.r * 0.54);
      this.spawnAsteroid(e.x + 14, e.y, e.r * 0.54);
    }

    const orbBonus = isBoss ? 300 : e.kind === 'cruiser' ? 90 : 35;
    this.dropLoot(e.x, e.y, orbBonus, isBoss || e.kind === 'cruiser');
    this.enemies.splice(enemyIndex, 1);

    if (isBoss) {
      this.bossesDefeated += 1;
      this.beamHazards = [];
      this.specialHazards = [];
      this.bossTelegraphText = null;
      // Collect remaining score orbs immediately on wave clear so player gets full score
      this.sweepRemainingOrbs();
      soundEngine.waveClear();
      this.screen = 'WAVE_SHOP';
      this.emitHud();
      this.callbacks.onWaveShopOpen(this.wave);
    } else {
      this.waveKills += 1;
    }
  }

  private sweepRemainingOrbs(): void {
    for (const orb of this.orbs) {
      this.addScore(orb.value);
    }
    this.orbs = [];
  }

  private firePlayerWeapons(): void {
    const p = this.player;
    const isRapid = p.rapidTimer > 0;
    const isTriple = p.tripleTimer > 0 || p.naturalSpread;
    const isSupercharged = p.energy >= 35;
    if (p.energy > 0) {
      p.energy = Math.max(0, p.energy - 0.55);
    }

    const dmg = p.baseDamage * (isRapid ? 1.1 : 1) * (isSupercharged ? 1.2 : 1);
    const pierce = p.piercing ? 2 : 1;

    soundEngine.shoot(p.shipId, isRapid);

    const mainColor =
      p.shipId === 'phantom'
        ? '#7dd3fc'
        : p.shipId === 'aegis'
          ? '#fbbf24'
          : p.shipId === 'solaris'
            ? '#fcd34d'
            : p.shipId === 'tempest'
              ? '#fb7185'
              : p.shipId === 'valkyrie'
                ? '#22d3ee'
                : isRapid || isSupercharged
                  ? '#fbbf24'
                  : '#38bdf8';

    if (p.shipId === 'phantom') {
      this.bullets.push({
        x: p.x,
        y: p.y - 24,
        vx: 0,
        vy: -18,
        dmg: dmg * 1.18,
        color: mainColor,
        length: 28,
        width: 3.4,
        pierceLeft: pierce,
        hitIds: new Set(),
      });
    } else if (p.shipId === 'aegis') {
      this.bullets.push({
        x: p.x - 12,
        y: p.y - 14,
        vx: -0.35,
        vy: -13,
        dmg: dmg * 0.74,
        color: mainColor,
        length: 17,
        width: 4.5,
        pierceLeft: pierce,
        hitIds: new Set(),
      });
      this.bullets.push({
        x: p.x + 12,
        y: p.y - 14,
        vx: 0.35,
        vy: -13,
        dmg: dmg * 0.74,
        color: mainColor,
        length: 17,
        width: 4.5,
        pierceLeft: pierce,
        hitIds: new Set(),
      });
    } else if (p.shipId === 'solaris') {
      this.bullets.push({
        x: p.x,
        y: p.y - 22,
        vx: 0,
        vy: -14.8,
        dmg: dmg * 0.78,
        color: mainColor,
        length: 20,
        width: 4,
        pierceLeft: pierce,
        hitIds: new Set(),
      });
    } else if (p.shipId === 'valkyrie') {
      this.bullets.push({
        x: p.x - 10,
        y: p.y - 15,
        vx: 0,
        vy: -15.6,
        dmg: dmg * 0.58,
        color: mainColor,
        length: 16,
        width: 3,
        pierceLeft: pierce,
        hitIds: new Set(),
      });
      this.bullets.push({
        x: p.x + 10,
        y: p.y - 15,
        vx: 0,
        vy: -15.6,
        dmg: dmg * 0.58,
        color: mainColor,
        length: 16,
        width: 3,
        pierceLeft: pierce,
        hitIds: new Set(),
      });
    } else {
      // Vanguard & Tempest twin cannons
      this.bullets.push({
        x: p.x - 9,
        y: p.y - 16,
        vx: 0,
        vy: -14.4,
        dmg: dmg * 0.66,
        color: mainColor,
        length: 18,
        width: 3.6,
        pierceLeft: pierce,
        hitIds: new Set(),
      });
      this.bullets.push({
        x: p.x + 9,
        y: p.y - 16,
        vx: 0,
        vy: -14.4,
        dmg: dmg * 0.66,
        color: mainColor,
        length: 18,
        width: 3.6,
        pierceLeft: pierce,
        hitIds: new Set(),
      });
    }

    if (isTriple) {
      const spreadDmg = dmg * (p.tripleTimer > 0 && p.naturalSpread ? 0.85 : 0.64);
      this.bullets.push({
        x: p.x - 14,
        y: p.y - 8,
        vx: -2.6,
        vy: -13.4,
        dmg: spreadDmg,
        color: '#f59e0b',
        length: 15,
        width: 3,
        pierceLeft: 1,
        hitIds: new Set(),
      });
      this.bullets.push({
        x: p.x + 14,
        y: p.y - 8,
        vx: 2.6,
        vy: -13.4,
        dmg: spreadDmg,
        color: '#f59e0b',
        length: 15,
        width: 3,
        pierceLeft: 1,
        hitIds: new Set(),
      });
    }

    for (let d = 0; d < p.droneCount; d++) {
      const side = d === 0 ? -1 : 1;
      const dx = p.x + side * 42;
      const dy = p.y + 8 + Math.sin(this.globalTime * 0.08 + d * 2) * 5;
      this.bullets.push({
        x: dx,
        y: dy - 10,
        vx: 0,
        vy: -13.5,
        dmg: dmg * 0.55,
        color: '#10b981',
        length: 13,
        width: 2.8,
        pierceLeft: 1,
        hitIds: new Set(),
      });
    }

    if (p.homingLevel > 0) {
      p.missileCounter += 1;
      const interval = Math.max(3, 6 - p.homingLevel);
      if (p.missileCounter >= interval) {
        p.missileCounter = 0;
        soundEngine.missile();
        const count = p.homingLevel >= 2 ? 2 : 1;
        for (let m = 0; m < count; m++) {
          const side = count === 1 ? (Math.random() > 0.5 ? 1 : -1) : m === 0 ? -1 : 1;
          this.bullets.push({
            x: p.x + side * 16,
            y: p.y,
            vx: side * 3.4,
            vy: -4.2,
            dmg: dmg * 1.45,
            color: '#f59e0b',
            length: 12,
            width: 4,
            pierceLeft: 1,
            hitIds: new Set(),
            isMissile: true,
            missileLife: 160,
          });
        }
      }
    }
    if (this.mpEnabled && this.mpClient) {
      const recent = this.bullets.slice(-10).map((b) => ({
        x: b.x,
        y: b.y,
        vx: b.vx,
        vy: b.vy,
        color: b.color,
        length: b.length,
        width: b.width,
        isMissile: b.isMissile,
      }));
      this.mpClient.sendPlayerFire(recent);
    }
  }

  // --- MAIN UPDATE ---
  private update(dt: number): void {
    this.globalTime += dt;

    if (this.shake > 0) this.shake = Math.max(0, this.shake - 0.85 * dt);
    if (this.damageFlash > 0) this.damageFlash = Math.max(0, this.damageFlash - 0.025 * dt);
    if (this.novaFlash > 0) this.novaFlash = Math.max(0, this.novaFlash - 0.022 * dt);
    if (this.bannerText) {
      this.bannerText.life -= dt;
      if (this.bannerText.life <= 0) this.bannerText = null;
    }

    const launchProgress = this.launchIntroTimer > 0 ? this.launchIntroTimer / 78 : 0;
    const warpMult =
      this.screen === 'PLAYING'
        ? this.launchIntroTimer > 0
          ? 1 + launchProgress * 7.5
          : this.player.dashTimer > 0
            ? 3.4
            : 1
        : 1;
    for (const c of this.clouds) {
      c.y += c.speed * (1 + launchProgress * 2.5) * dt;
      if (c.y - c.r > ARENA_H) {
        c.y = -c.r;
        c.x = Math.random() * ARENA_W;
      }
    }
    for (const s of this.stars) {
      s.y += s.speed * warpMult * dt;
      if (s.y > ARENA_H + 8) {
        s.y = -8;
        s.x = Math.random() * ARENA_W;
      }
    }

    if (this.screen !== 'PLAYING') return;

    if (this.hitStopTimer > 0) {
      this.hitStopTimer -= dt;
      return;
    }

    const p = this.player;

    if (this.launchIntroTimer > 0) {
      this.launchIntroTimer = Math.max(0, this.launchIntroTimer - dt);
      const targetY = ARENA_H - 118;
      p.y += (targetY - p.y) * Math.min(1, 0.11 * dt);
      p.x += (ARENA_W / 2 - p.x) * Math.min(1, 0.1 * dt);

      if (this.launchIntroTimer > 20) {
        p.afterimages.push({ x: p.x, y: p.y, tilt: 0, life: 12, maxLife: 12 });
      }
      if (this.launchIntroTimer > 12 && Math.random() < 0.9) {
        this.particles.push({
          x: p.x + (Math.random() - 0.5) * 14,
          y: p.y + 22,
          vx: (Math.random() - 0.5) * 1.4,
          vy: Math.random() * 6 + 6,
          size: Math.random() * 3.4 + 1.8,
          life: 16,
          maxLife: 16,
          color: Math.random() > 0.4 ? '#38bdf8' : '#f59e0b',
          drag: 0.94,
        });
      }
    }

    if (this.combo > 1) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 1;
    }

    if (p.invulnTimer > 0) p.invulnTimer -= dt;
    if (p.tripleTimer > 0) p.tripleTimer -= dt;
    if (p.rapidTimer > 0) p.rapidTimer -= dt;
    if (p.dashCooldown > 0) p.dashCooldown = Math.max(0, p.dashCooldown - dt);
    if (p.dashTimer > 0) p.dashTimer = Math.max(0, p.dashTimer - dt);

    if (!this.mpLocalDowned) {
      let mx = 0;
      let my = 0;
      if (this.keys['ArrowLeft'] || this.keys['KeyA']) mx -= 1;
      if (this.keys['ArrowRight'] || this.keys['KeyD']) mx += 1;
      if (this.keys['ArrowUp'] || this.keys['KeyW']) my -= 1;
      if (this.keys['ArrowDown'] || this.keys['KeyS']) my += 1;

      if (mx !== 0 && my !== 0) {
        mx *= 0.7071;
        my *= 0.7071;
      }

      if (this.launchIntroTimer > 18) {
        // Hold manual movement briefly during the peak of hyperspace entry
        p.x = Math.max(p.radius + 10, Math.min(ARENA_W - p.radius - 10, p.x));
      } else if (p.dashTimer > 0) {
        p.afterimages.push({ x: p.x, y: p.y, tilt: p.tilt, life: 12, maxLife: 12 });
      } else if (this.pointerActive && this.pointerTarget) {
        const dx = this.pointerTarget.x - p.x;
        const dy = this.pointerTarget.y - p.y;
        p.vx = dx * 0.24;
        p.vy = dy * 0.24;
        mx = Math.max(-1, Math.min(1, dx / 25));
      } else {
        p.vx = p.vx * 0.7 + mx * p.baseSpeed * 0.3;
        p.vy = p.vy * 0.7 + my * p.baseSpeed * 0.3;
      }

      if (this.launchIntroTimer <= 18) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.tilt = p.tilt * 0.8 + mx * 0.4 * 0.2;
        p.x = Math.max(p.radius + 10, Math.min(ARENA_W - p.radius - 10, p.x));
        p.y = Math.max(p.radius + 16, Math.min(ARENA_H - p.radius - 16, p.y));
      }

      if (Math.random() < 0.85) {
        this.particles.push({
          x: p.x + (Math.random() - 0.5) * 8,
          y: p.y + 19,
          vx: (Math.random() - 0.5) * 0.7,
          vy: Math.random() * 2.6 + 2.2,
          size: Math.random() * 2.8 + 1.4,
          life: 10,
          maxLife: 10,
          color: p.dashTimer > 0 ? '#38bdf8' : '#f59e0b',
          drag: 0.95,
        });
      }

      // Gentle passive solar energy trickle
      p.energy = Math.min(100, p.energy + 0.045 * dt);

      if (p.shootTimer > 0) p.shootTimer -= dt;
      const activeDelay = p.rapidTimer > 0 ? p.fireDelay * 0.55 : p.fireDelay;
      const wantsFire = this.autoFire || this.keys['Space'] || this.mouseDown;
      if (wantsFire && p.shootTimer <= 0) {
        p.shootTimer = activeDelay;
        this.firePlayerWeapons();
      }
    }

    for (let i = p.afterimages.length - 1; i >= 0; i--) {
      p.afterimages[i].life -= dt;
      if (p.afterimages[i].life <= 0) p.afterimages.splice(i, 1);
    }

    // Multiplayer teammate interpolation, remote shots & revive tether
    if (this.mpEnabled) {
      for (const rp of this.mpRemotePlayers.values()) {
        const lerp = Math.min(1, 0.34 * dt);
        rp.x += (rp.targetX - rp.x) * lerp;
        rp.y += (rp.targetY - rp.y) * lerp;
        rp.tilt += (rp.targetTilt - rp.tilt) * lerp;
      }

      for (let i = this.mpRemoteShots.length - 1; i >= 0; i--) {
        const rs = this.mpRemoteShots[i];
        rs.x += rs.vx * dt;
        rs.y += rs.vy * dt;
        rs.life -= dt;
        if (rs.life <= 0 || rs.y < -40 || rs.y > ARENA_H + 40 || rs.x < -40 || rs.x > ARENA_W + 40) {
          this.mpRemoteShots.splice(i, 1);
        }
      }

      // Send local player state at ~20Hz
      this.mpStateSendAccum += dt;
      if (this.mpStateSendAccum >= 3) {
        this.mpStateSendAccum = 0;
        this.sendMpPlayerStateNow();
      }

      // Squadron Revive pulse when flying close to a downed teammate
      let reviveTarget: RemotePlayerState | null = null;
      if (!this.mpLocalDowned) {
        for (const rp of this.mpRemotePlayers.values()) {
          if (!rp.alive && Math.hypot(rp.x - p.x, rp.y - p.y) <= 86) {
            reviveTarget = rp;
            break;
          }
        }
      }
      this.mpReviveTargetId = reviveTarget ? reviveTarget.id : null;
      if (reviveTarget && this.mpClient) {
        this.mpReviveSendAccum += dt;
        if (this.mpReviveSendAccum >= 4) {
          this.mpReviveSendAccum = 0;
          this.mpClient.sendRevivePulse(reviveTarget.id, 0.055);
          this.spawnSparks(reviveTarget.x, reviveTarget.y, '#22d3ee', 2);
        }
      }
    }

    // Update Player Bullets & Missiles
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      if (b.isMissile) {
        b.missileLife = (b.missileLife ?? 120) - dt;
        let bestEnemy: Enemy | null = null;
        let bestDist = Infinity;
        for (const e of this.enemies) {
          const d = Math.hypot(e.x - b.x, e.y - b.y);
          if (d < bestDist) {
            bestDist = d;
            bestEnemy = e;
          }
        }
        if (bestEnemy) {
          const desiredAng = Math.atan2(bestEnemy.y - b.y, bestEnemy.x - b.x);
          const curAng = Math.atan2(b.vy, b.vx);
          let diff = desiredAng - curAng;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          const nextAng = curAng + Math.max(-0.14 * dt, Math.min(0.14 * dt, diff));
          const spd = Math.min(11.5, Math.hypot(b.vx, b.vy) + 0.25 * dt);
          b.vx = Math.cos(nextAng) * spd;
          b.vy = Math.sin(nextAng) * spd;
        }
        if (Math.random() < 0.7) {
          this.particles.push({
            x: b.x,
            y: b.y,
            vx: (Math.random() - 0.5) * 0.5,
            vy: (Math.random() - 0.5) * 0.5,
            size: 2.2,
            life: 10,
            maxLife: 10,
            color: '#fbbf24',
            drag: 0.9,
          });
        }
        if ((b.missileLife ?? 0) <= 0) {
          this.bullets.splice(i, 1);
          continue;
        }
      }

      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.y < -35 || b.y > ARENA_H + 35 || b.x < -35 || b.x > ARENA_W + 35) {
        this.bullets.splice(i, 1);
      }
    }

    // Update Enemy Bullets
    for (let i = this.enemyBullets.length - 1; i >= 0; i--) {
      const eb = this.enemyBullets[i];
      eb.x += eb.vx * dt;
      eb.y += eb.vy * dt;
      if (eb.y > ARENA_H + 30 || eb.y < -40 || eb.x < -30 || eb.x > ARENA_W + 30) {
        this.enemyBullets.splice(i, 1);
        continue;
      }
      if (!this.mpLocalDowned && Math.hypot(eb.x - p.x, eb.y - p.y) < eb.r + p.radius - 4) {
        this.enemyBullets.splice(i, 1);
        this.damagePlayer();
        if (this.screen !== 'PLAYING') return;
      }
    }

    // Wave / Boss Logic -> Solo spawns locally; Co-Op is driven authoritatively by server
    if (!this.mpEnabled) {
      const hasBoss = this.enemies.some((e) => e.kind === 'boss');
      if (!hasBoss) {
        if (this.waveKills >= this.waveTarget) {
          if (!this.bossSpawnedThisWave) {
            this.bossSpawnedThisWave = true;
            this.spawnBoss();
          }
        } else {
          this.spawnTimer -= dt;
          if (this.spawnTimer <= 0) {
            this.spawnEnemy();
            this.spawnTimer = Math.max(15, 45 - this.wave * 3.1);
          }
        }
      }
    }

    // Update Player Orbital Beams (Lv 4 Special)
    for (let i = this.playerBeams.length - 1; i >= 0; i--) {
      const pb = this.playerBeams[i];
      const isAllyVisualBeam = pb.tickAccum >= 500;
      if (!isAllyVisualBeam) {
        pb.x = p.x;
        pb.y = p.y - 16;
      }
      pb.life -= dt;
      if (!isAllyVisualBeam) {
        pb.tickAccum += dt;
        for (let bIdx = this.enemyBullets.length - 1; bIdx >= 0; bIdx--) {
          const eb = this.enemyBullets[bIdx];
          if (Math.abs(eb.x - pb.x) < pb.width * 0.6 && eb.y < pb.y) {
            this.enemyBullets.splice(bIdx, 1);
          }
        }
        if (pb.tickAccum >= 4) {
          pb.tickAccum = 0;
          for (let eIdx = this.enemies.length - 1; eIdx >= 0; eIdx--) {
            const e = this.enemies[eIdx];
            if (e.y < pb.y && Math.abs(e.x - pb.x) < pb.width * 0.55 + e.r) {
              const dmg = p.baseDamage * 2.1;
              e.flash = 4;
              this.spawnSparks(e.x, e.y, pb.color, 4);
              if (this.mpEnabled && this.mpClient) {
                this.mpClient.sendEnemyHit(e.id, dmg);
              } else {
                e.hp -= dmg;
                if (e.hp <= 0) {
                  this.handleEnemyDestroyed(eIdx);
                  if (this.screen !== 'PLAYING') return;
                }
              }
            }
          }
        }
      }
      if (pb.life <= 0) {
        this.playerBeams.splice(i, 1);
      }
    }

    // Update Boss Laser / Beam Hazards
    for (let i = this.beamHazards.length - 1; i >= 0; i--) {
      const bh = this.beamHazards[i];
      if (bh.telegraph > 0) {
        bh.telegraph -= dt;
      } else {
        bh.active -= dt;
        if (bh.hitCooldown > 0) bh.hitCooldown -= dt;
        if (bh.hitCooldown <= 0) {
          const dx = p.x - bh.x;
          const dy = p.y - bh.y;
          const dirX = Math.cos(bh.angle);
          const dirY = Math.sin(bh.angle);
          const proj = dx * dirX + dy * dirY;
          if (proj > 0 && proj < bh.length) {
            const perpDist = Math.abs(dx * -dirY + dy * dirX);
            if (perpDist < bh.width * 0.45 + p.radius - 3) {
              bh.hitCooldown = 22;
              this.damagePlayer();
              if (this.screen !== 'PLAYING') return;
            }
          }
        }
        if (bh.active <= 0) {
          this.beamHazards.splice(i, 1);
        }
      }
    }

    // Update Cryo Bombs & Proximity Void Mines
    for (let i = this.specialHazards.length - 1; i >= 0; i--) {
      const sh = this.specialHazards[i];
      sh.pulse += 0.14 * dt;
      sh.timer -= dt;
      if (sh.kind === 'cryo_bomb') {
        sh.x += sh.vx * dt;
        sh.y += sh.vy * dt;
        if (sh.timer <= 0 || Math.hypot(sh.x - p.x, sh.y - p.y) < sh.r + p.radius + 26) {
          soundEngine.cryoBurst();
          this.addRing(sh.x, sh.y, 96, '#67e8f9', 3);
          for (let k = 0; k < 8; k++) {
            const ang = (k / 8) * Math.PI * 2 + 0.2;
            this.enemyBullets.push({
              x: sh.x,
              y: sh.y,
              vx: Math.cos(ang) * 4.4,
              vy: Math.sin(ang) * 4.4,
              r: 5.5,
              color: '#67e8f9',
            });
          }
          this.specialHazards.splice(i, 1);
          continue;
        }
      } else {
        sh.x += sh.vx * dt;
        sh.y += sh.vy * dt;
        sh.vx *= Math.pow(0.95, dt);
        sh.vy *= Math.pow(0.95, dt);
        const dist = Math.hypot(sh.x - p.x, sh.y - p.y);
        if (dist < sh.r + p.radius + 36 || sh.timer <= 0) {
          soundEngine.explosion('medium');
          this.addRing(sh.x, sh.y, 82, '#a78bfa', 3);
          this.spawnSparks(sh.x, sh.y, '#a78bfa', 14);
          if (dist < 64 + p.radius) {
            this.damagePlayer();
            if (this.screen !== 'PLAYING') return;
          } else {
            for (let k = 0; k < 6; k++) {
              const ang = (k / 6) * Math.PI * 2;
              this.enemyBullets.push({
                x: sh.x,
                y: sh.y,
                vx: Math.cos(ang) * 4.1,
                vy: Math.sin(ang) * 4.1,
                r: 5,
                color: '#a78bfa',
              });
            }
          }
          this.specialHazards.splice(i, 1);
          continue;
        }
      }
    }

    // Update Enemies
    const mission = getMissionSpec(this.wave);
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.flash > 0) e.flash -= dt;

      // Realistic damaged hull smoke below 50% HP
      if (e.kind !== 'asteroid' && e.hp < e.maxHp * 0.5 && Math.random() < 0.18 * dt) {
        this.particles.push({
          x: e.x + (Math.random() - 0.5) * e.r * 0.7,
          y: e.y + (Math.random() - 0.5) * e.r * 0.4,
          vx: (Math.random() - 0.5) * 0.5,
          vy: -0.7 - Math.random() * 0.8,
          size: Math.random() * 2.8 + 1.8,
          life: 16,
          maxLife: 16,
          color: Math.random() > 0.35 ? '#64748b' : '#f97316',
          drag: 0.96,
        });
      }

      if (this.mpEnabled) {
        const target = this.mpEnemyTargets.get(e.id);
        if (target) {
          const lerp = Math.min(1, 0.36 * dt);
          e.x += (target.x - e.x) * lerp;
          e.y += (target.y - e.y) * lerp;
          e.rot = target.rot;
        }
        // Check local collisions against mirrored enemy below
        if (e.y > ARENA_H + e.r + 45) continue;

        if (!this.mpLocalDowned && Math.hypot(e.x - p.x, e.y - p.y) < e.r + p.radius - 4) {
          this.damagePlayer();
          if (this.screen !== 'PLAYING') return;
          if (e.kind !== 'boss' && this.mpClient) {
            this.mpClient.sendEnemyHit(e.id, 30);
          }
        }

        for (let j = this.bullets.length - 1; j >= 0; j--) {
          const b = this.bullets[j];
          if (b.hitIds.has(e.id)) continue;
          if (Math.hypot(e.x - b.x, e.y - b.y) < e.r + (b.isMissile ? 10 : 7)) {
            b.hitIds.add(e.id);
            b.pierceLeft -= 1;
            if (b.pierceLeft <= 0) {
              this.bullets.splice(j, 1);
            }
            e.flash = 4;
            soundEngine.hitTick();
            this.spawnSparks(b.x, b.y, b.isMissile ? '#f59e0b' : '#f8fafc', b.isMissile ? 10 : 4);
            this.mpClient?.sendEnemyHit(e.id, b.dmg);
          }
        }
        continue;
      }

      if (e.freezeTimer > 0) {
        e.freezeTimer = Math.max(0, e.freezeTimer - dt);
      }
      const moveFactor = e.freezeTimer > 0 ? 0.22 : 1;

      if (e.kind === 'asteroid') {
        e.x += e.vx * moveFactor * dt;
        e.y += e.vy * moveFactor * dt;
        e.rot += e.rotSpeed * moveFactor * dt;
      } else if (e.kind === 'scout') {
        e.x += e.vx * moveFactor * dt;
        e.y += e.vy * moveFactor * dt;
        if (e.freezeTimer <= 0) {
          e.fireTimer -= dt;
          if (e.fireTimer <= 0 && e.y > 24 && e.y < ARENA_H * 0.65) {
            e.fireTimer = Math.max(52, 108 - this.wave * 4);
            const ang = Math.atan2(p.y - e.y, p.x - e.x);
            this.enemyBullets.push({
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
        e.phase += 0.058 * moveFactor * dt;
        e.x = Math.max(28, Math.min(ARENA_W - 28, e.baseX + Math.sin(e.phase) * 85));
        e.y += e.vy * moveFactor * dt;
        if (e.freezeTimer <= 0) {
          e.fireTimer -= dt;
          if (e.fireTimer <= 0 && e.y > 20 && e.y < ARENA_H * 0.62) {
            e.fireTimer = 92;
            this.enemyBullets.push({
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
          e.y += e.vy * moveFactor * dt;
        } else if (e.freezeTimer <= 0) {
          if (e.chargeTimer > 0) {
            e.chargeTimer -= dt;
            if (e.chargeTimer <= 0) {
              this.enemyBullets.push({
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
            e.fireTimer -= dt;
            e.aimAngle = Math.atan2(p.y - e.y, p.x - e.x);
            if (e.fireTimer <= 0) {
              e.chargeTimer = 42;
            }
          }
          e.y += 0.25 * dt;
        }
      } else if (e.kind === 'cruiser') {
        e.x += e.vx * moveFactor * dt;
        if (e.x < e.r + 14 || e.x > ARENA_W - e.r - 14) e.vx *= -1;
        e.y += e.vy * moveFactor * dt;
        if (e.freezeTimer <= 0) {
          e.fireTimer -= dt;
          if (e.fireTimer <= 0 && e.y > 24 && e.y < ARENA_H * 0.64) {
            e.fireTimer = 90;
            for (const offset of [-0.3, 0, 0.3]) {
              const ang = Math.PI / 2 + offset;
              this.enemyBullets.push({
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
          e.y += e.vy * moveFactor * dt;
        } else if (e.freezeTimer <= 0) {
          const speedMult = enraged ? 1.4 : 1;
          e.x += e.vx * speedMult * dt;
          if (e.x < e.r + 32 || e.x > ARENA_W - e.r - 32) e.vx *= -1;

          // Boss Special Attack Cycle with realistic telegraph warning
          if (e.specialTelegraph > 0) {
            e.specialTelegraph -= dt;
            if (e.specialTelegraph <= 0) {
              this.triggerBossSpecial(e, mission);
              e.specialTimer = enraged ? 195 : 255;
            }
          } else {
            e.specialTimer -= dt;
            if (e.specialTimer <= 0) {
              e.specialTelegraph = 56;
              this.bossTelegraphText = mission.bossSpecialTelegraph;
              soundEngine.specialTelegraph();
              this.addFloatingText(e.x, e.y + 58, mission.bossSpecialTelegraph, '#ef4444', 17);
              // Spawn visual telegraph beams for beam-based special attacks
              if (mission.bossSpecialId === 'thermal_cutter') {
                for (const offset of [-0.28, 0.28]) {
                  this.beamHazards.push({
                    x: e.x + (offset < 0 ? -34 : 34),
                    y: e.y + 30,
                    angle: Math.PI / 2 + offset,
                    width: 24,
                    length: 920,
                    telegraph: 56,
                    active: 0,
                    color: '#f59e0b',
                    hitCooldown: 0,
                  });
                }
              } else if (mission.bossSpecialId === 'rail_crossfire') {
                for (const ox of [-46, 46]) {
                  this.beamHazards.push({
                    x: e.x + ox,
                    y: e.y + 24,
                    angle: Math.atan2(p.y - (e.y + 24), p.x - (e.x + ox)),
                    width: 18,
                    length: 950,
                    telegraph: 56,
                    active: 0,
                    color: '#fb7185',
                    hitCooldown: 0,
                  });
                }
              } else if (mission.bossSpecialId === 'solar_beam') {
                for (const laneX of [p.x, Math.max(80, Math.min(ARENA_W - 80, e.x))]) {
                  this.beamHazards.push({
                    x: laneX,
                    y: 0,
                    angle: Math.PI / 2,
                    width: 58,
                    length: ARENA_H + 40,
                    telegraph: 56,
                    active: 0,
                    color: '#fde047',
                    hitCooldown: 0,
                  });
                }
              }
            }
          }

          e.fireTimer -= dt;
          if (e.fireTimer <= 0) {
            e.patternIdx = (e.patternIdx + 1) % (enraged ? 4 : 3);
            if (e.patternIdx === 0) {
              e.fireTimer = enraged ? 36 : 48;
              const count = enraged ? 10 : 7;
              for (let k = 0; k < count; k++) {
                const ang = (k / (count - 1)) * Math.PI * 0.78 + Math.PI * 0.11;
                this.enemyBullets.push({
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
              const ang = Math.atan2(p.y - e.y, p.x - e.x);
              for (const ox of [-36, 36]) {
                this.enemyBullets.push({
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
                this.enemyBullets.push({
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
                this.enemyBullets.push({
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

      if (e.y > ARENA_H + e.r + 40) {
        this.enemies.splice(i, 1);
        continue;
      }

      if (Math.hypot(e.x - p.x, e.y - p.y) < e.r + p.radius - 4) {
        this.damagePlayer();
        if (this.screen !== 'PLAYING') return;
        if (e.kind !== 'boss') {
          this.addExplosion(e.x, e.y, '#f59e0b', '#ef4444', 18, 1);
          this.enemies.splice(i, 1);
          continue;
        }
      }

      let killed = false;
      for (let j = this.bullets.length - 1; j >= 0; j--) {
        const b = this.bullets[j];
        if (b.hitIds.has(e.id)) continue;
        if (Math.hypot(e.x - b.x, e.y - b.y) < e.r + (b.isMissile ? 10 : 7)) {
          b.hitIds.add(e.id);
          b.pierceLeft -= 1;
          if (b.pierceLeft <= 0) {
            this.bullets.splice(j, 1);
          }

          e.hp -= b.dmg;
          e.flash = 4;
          soundEngine.hitTick();
          this.spawnSparks(b.x, b.y, b.isMissile ? '#f59e0b' : '#f8fafc', b.isMissile ? 10 : 4);

          if (e.hp <= 0) {
            killed = true;
            this.handleEnemyDestroyed(i);
            if (this.screen !== 'PLAYING') return;
            break;
          }
        }
      }
      if (killed) continue;
    }

    // Update Magnetic Score Orbs
    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const orb = this.orbs[i];
      orb.life -= dt;
      const dist = Math.hypot(p.x - orb.x, p.y - orb.y);
      if (dist < 185) {
        const pull = (1 - dist / 185) * 1.2 + 0.35;
        const ang = Math.atan2(p.y - orb.y, p.x - orb.x);
        orb.vx += Math.cos(ang) * pull * dt;
        orb.vy += Math.sin(ang) * pull * dt;
      } else {
        orb.vx *= 0.96;
        orb.vy = orb.vy * 0.96 + 0.08 * dt;
      }
      orb.x += orb.vx * dt;
      orb.y += orb.vy * dt;

      if (dist < p.radius + 14) {
        this.addScore(orb.value);
        soundEngine.credit();
        this.orbs.splice(i, 1);
        continue;
      }
      if (orb.life <= 0 || orb.y > ARENA_H + 30) {
        this.orbs.splice(i, 1);
      }
    }

    // Spawn & Update In-Space Orbital Charging Stations
    if (!this.mpEnabled && this.stations.length === 0) {
      this.stationSpawnTimer -= dt;
      if (this.stationSpawnTimer <= 0) {
        this.stationSpawnTimer = 920;
        const sx = Math.random() * (ARENA_W - 220) + 110;
        this.stations.push({
          id: this.nextEnemyId++,
          x: sx,
          y: -70,
          targetY: ARENA_H * 0.44 + (Math.random() - 0.5) * 90,
          r: 76,
          rot: 0,
          stayTimer: 620,
          pulse: 0,
          docked: false,
          dockedPlayerIds: [],
          shieldProgress: 0,
          hullProgress: 0,
          soundTickAccum: 0,
        });
        this.addFloatingText(sx, 58, 'ORBITAL RECHARGE STATION INBOUND', '#22d3ee', 16);
      }
    }

    let currentlyCharging = false;
    for (let i = this.stations.length - 1; i >= 0; i--) {
      const st = this.stations[i];
      st.rot += 0.015 * dt;
      st.pulse += 0.09 * dt;

      if (!this.mpEnabled) {
        if (st.y < st.targetY && st.stayTimer > 0) {
          st.y += 1.9 * dt;
        } else if (st.stayTimer > 0) {
          st.stayTimer -= dt;
        } else {
          st.y += 1.6 * dt;
        }
      }

      const dist = Math.hypot(p.x - st.x, p.y - st.y);
      st.docked = !this.mpLocalDowned && dist < st.r + p.radius;

      if (st.docked) {
        currentlyCharging = true;
        const eff = p.chargeEfficiency;
        p.energy = Math.min(100, p.energy + 0.65 * eff * dt);
        p.novaCharge = Math.min(100, p.novaCharge + 0.25 * eff * dt);

        if (p.shield < p.maxShield) {
          st.shieldProgress += 0.014 * eff * dt;
          if (st.shieldProgress >= 1) {
            st.shieldProgress = 0;
            p.shield += 1;
            soundEngine.chargeComplete();
            this.addRing(p.x, p.y, 44, '#38bdf8', 2.5);
            this.addFloatingText(p.x, p.y - 26, 'SHIELD CHARGED +1', '#38bdf8', 15);
          }
        }

        if (p.hp < p.maxHp) {
          st.hullProgress += 0.008 * eff * dt;
          if (st.hullProgress >= 1) {
            st.hullProgress = 0;
            p.hp += 1;
            soundEngine.chargeComplete();
            this.addRing(p.x, p.y, 44, '#10b981', 2.5);
            this.addFloatingText(p.x, p.y - 26, 'HULL REFILLED +1', '#10b981', 15);
          }
        }

        st.soundTickAccum += dt;
        if (st.soundTickAccum >= 12) {
          st.soundTickAccum = 0;
          soundEngine.chargeTick((p.energy / 100) * 260);
          this.spawnSparks(p.x, p.y, '#22d3ee', 4);
        }
      }

      if (st.y > ARENA_H + 95) {
        this.stations.splice(i, 1);
      }
    }
    this.isChargingInArena = currentlyCharging;

    // Update Powerups
    for (let i = this.powerups.length - 1; i >= 0; i--) {
      const pw = this.powerups[i];
      pw.y += pw.vy * dt;
      pw.pulse += 0.1 * dt;
      if (pw.y > ARENA_H + 30) {
        this.powerups.splice(i, 1);
        continue;
      }

      if (Math.hypot(pw.x - p.x, pw.y - p.y) < pw.r + p.radius + 10) {
        soundEngine.powerup();
        if (pw.kind === 'triple') {
          p.tripleTimer = 600;
          p.energy = Math.min(100, p.energy + 25);
          this.addRing(pw.x, pw.y, 44, '#f59e0b', 2.5);
          this.addFloatingText(pw.x, pw.y - 10, 'TRIPLE VOLLEY', '#f59e0b', 16);
        } else if (pw.kind === 'rapid') {
          p.rapidTimer = 520;
          p.energy = Math.min(100, p.energy + 30);
          this.addRing(pw.x, pw.y, 44, '#38bdf8', 2.5);
          this.addFloatingText(pw.x, pw.y - 10, 'OVERDRIVE FIRE', '#38bdf8', 16);
        } else if (pw.kind === 'shield') {
          p.shield = Math.min(p.maxShield, p.shield + 1);
          this.addRing(pw.x, pw.y, 44, '#38bdf8', 2.5);
          this.addFloatingText(pw.x, pw.y - 10, 'SHIELD +1', '#38bdf8', 16);
        } else if (pw.kind === 'heal') {
          p.hp = Math.min(p.maxHp, p.hp + 1);
          this.addRing(pw.x, pw.y, 44, '#10b981', 2.5);
          this.addFloatingText(pw.x, pw.y - 10, 'HULL REPAIRED', '#10b981', 16);
        }
        this.powerups.splice(i, 1);
        this.emitHud();
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= Math.pow(pt.drag, dt);
      pt.vy *= Math.pow(pt.drag, dt);
      pt.life -= dt;
      if (pt.life <= 0) this.particles.splice(i, 1);
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      r.r += (r.maxR / r.maxLife) * dt;
      if (r.life <= 0) this.rings.splice(i, 1);
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.y -= 0.72 * dt;
      ft.life -= dt;
      if (ft.life <= 0) this.floatingTexts.splice(i, 1);
    }

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 3) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }
  }

  // --- RENDERING ---
  private drawPlayerShip(
    x: number,
    y: number,
    tilt: number,
    alpha = 1,
    tintOverride?: string,
    shipIdOverride?: ShipId,
    dashingOverride?: boolean
  ): void {
    const ctx = this.ctx;
    const shipId = shipIdOverride ?? this.player.shipId;
    const isDashing = dashingOverride ?? this.player.dashTimer > 0;
    const spec = SHIP_SPECS[shipId];
    const hull = tintOverride ?? spec.hullColor;
    const accent = tintOverride ?? spec.accentColor;
    const trim = tintOverride ?? spec.trimColor;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.scale(1 - Math.abs(tilt) * 0.3, 1);

    const flameLen = 16 + Math.random() * 11 + (isDashing ? 18 : 0);
    const flameColor = isDashing ? '#38bdf8' : '#f59e0b';
    if (shipId === 'aegis') {
      for (const ox of [-10, 10]) {
        ctx.beginPath();
        ctx.moveTo(ox - 4, 16);
        ctx.lineTo(ox, 16 + flameLen * 0.9);
        ctx.lineTo(ox + 4, 16);
        ctx.fillStyle = flameColor;
        ctx.fill();
      }
    } else {
      ctx.beginPath();
      ctx.moveTo(-6, 16);
      ctx.lineTo(0, 16 + flameLen);
      ctx.lineTo(6, 16);
      ctx.fillStyle = flameColor;
      ctx.fill();
    }

    if (shipId === 'phantom') {
      ctx.beginPath();
      ctx.moveTo(0, -27);
      ctx.lineTo(19, 17);
      ctx.lineTo(6, 11);
      ctx.lineTo(0, 18);
      ctx.lineTo(-6, 11);
      ctx.lineTo(-19, 17);
      ctx.closePath();
      ctx.fillStyle = hull;
      ctx.fill();
      ctx.strokeStyle = trim;
      ctx.lineWidth = 1.8;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, -22);
      ctx.lineTo(5, 8);
      ctx.lineTo(-5, 8);
      ctx.closePath();
      ctx.fillStyle = '#1e293b';
      ctx.fill();
    } else if (shipId === 'aegis') {
      ctx.beginPath();
      ctx.moveTo(0, -22);
      ctx.lineTo(12, -10);
      ctx.lineTo(25, 8);
      ctx.lineTo(22, 18);
      ctx.lineTo(10, 14);
      ctx.lineTo(0, 18);
      ctx.lineTo(-10, 14);
      ctx.lineTo(-22, 18);
      ctx.lineTo(-25, 8);
      ctx.lineTo(-12, -10);
      ctx.closePath();
      ctx.fillStyle = hull;
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = trim;
      ctx.fillRect(-19, -2, 4, 14);
      ctx.fillRect(15, -2, 4, 14);
    } else if (shipId === 'solaris') {
      // Swept golden tri-beam cruiser
      ctx.beginPath();
      ctx.moveTo(0, -26);
      ctx.lineTo(8, -8);
      ctx.lineTo(26, 4);
      ctx.lineTo(16, 17);
      ctx.lineTo(6, 12);
      ctx.lineTo(0, 18);
      ctx.lineTo(-6, 12);
      ctx.lineTo(-16, 17);
      ctx.lineTo(-26, 4);
      ctx.lineTo(-8, -8);
      ctx.closePath();
      ctx.fillStyle = hull;
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = trim;
      ctx.fillRect(-20, 2, 7, 3);
      ctx.fillRect(13, 2, 7, 3);
    } else if (shipId === 'tempest') {
      // Heavy angular missile corvette
      ctx.beginPath();
      ctx.moveTo(0, -23);
      ctx.lineTo(10, -12);
      ctx.lineTo(20, -4);
      ctx.lineTo(23, 15);
      ctx.lineTo(12, 16);
      ctx.lineTo(7, 10);
      ctx.lineTo(0, 17);
      ctx.lineTo(-7, 10);
      ctx.lineTo(-12, 16);
      ctx.lineTo(-23, 15);
      ctx.lineTo(-20, -4);
      ctx.lineTo(-10, -12);
      ctx.closePath();
      ctx.fillStyle = hull;
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Missile pod tips
      ctx.fillStyle = trim;
      ctx.fillRect(-19, -4, 4, 11);
      ctx.fillRect(15, -4, 4, 11);
    } else if (shipId === 'valkyrie') {
      // Forward-swept energy support frigate
      ctx.beginPath();
      ctx.moveTo(0, -24);
      ctx.lineTo(8, -4);
      ctx.lineTo(24, -14);
      ctx.lineTo(20, 14);
      ctx.lineTo(8, 12);
      ctx.lineTo(0, 18);
      ctx.lineTo(-8, 12);
      ctx.lineTo(-20, 14);
      ctx.lineTo(-24, -14);
      ctx.lineTo(-8, -4);
      ctx.closePath();
      ctx.fillStyle = hull;
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.9;
      ctx.stroke();

      ctx.fillStyle = trim;
      ctx.fillRect(-17, -6, 3, 12);
      ctx.fillRect(14, -6, 3, 12);
    } else {
      ctx.beginPath();
      ctx.moveTo(0, -24);
      ctx.lineTo(9, -6);
      ctx.lineTo(22, 15);
      ctx.lineTo(10, 12);
      ctx.lineTo(6, 18);
      ctx.lineTo(0, 14);
      ctx.lineTo(-6, 18);
      ctx.lineTo(-10, 12);
      ctx.lineTo(-22, 15);
      ctx.lineTo(-9, -6);
      ctx.closePath();
      ctx.fillStyle = hull;
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.8;
      ctx.stroke();

      ctx.fillStyle = accent;
      ctx.fillRect(-15, 6, 5, 3);
      ctx.fillRect(10, 6, 5, 3);
    }

    ctx.beginPath();
    ctx.ellipse(0, -5, 3.8, 8.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#0ea5e9';
    ctx.fill();
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.restore();
  }

  private draw(): void {
    const ctx = this.ctx;
    ctx.save();

    if (this.shake > 0) {
      ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
    }

    const mission = getMissionSpec(this.wave);

    ctx.fillStyle = '#050811';
    ctx.fillRect(0, 0, ARENA_W, ARENA_H);

    // Realistic planetary / orbital atmospheric horizon curve per sector
    const horizGrad = ctx.createRadialGradient(ARENA_W * 0.5, ARENA_H + 340, 260, ARENA_W * 0.5, ARENA_H + 340, 620);
    horizGrad.addColorStop(0, mission.horizonColor);
    horizGrad.addColorStop(0.55, mission.backdropTint);
    horizGrad.addColorStop(1, 'rgba(5, 8, 17, 0)');
    ctx.fillStyle = horizGrad;
    ctx.fillRect(0, ARENA_H * 0.45, ARENA_W, ARENA_H * 0.55);

    for (let idx = 0; idx < this.clouds.length; idx++) {
      const c = this.clouds[idx];
      const cloudColor = idx % 2 === 0 ? mission.backdropTint : mission.backdropSecondary;
      const grad = ctx.createRadialGradient(c.x, c.y, 10, c.x, c.y, c.r);
      grad.addColorStop(0, cloudColor);
      grad.addColorStop(1, 'rgba(5, 8, 17, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
      ctx.fill();
    }

    const dashing = this.screen === 'PLAYING' && (this.player.dashTimer > 0 || this.launchIntroTimer > 15);
    const streakScale = this.launchIntroTimer > 15 ? 4 + (this.launchIntroTimer / 78) * 14 : 7;
    for (const s of this.stars) {
      ctx.globalAlpha = s.alpha;
      ctx.fillStyle = s.color;
      if (dashing) {
        ctx.fillRect(s.x, s.y, s.size, s.size * streakScale);
      } else {
        ctx.fillRect(s.x, s.y, s.size, s.size);
      }
    }
    ctx.globalAlpha = 1;

    if (this.screen === 'TITLE_MENU' || this.screen === 'HANGAR' || this.screen === 'MP_LOBBY') {
      ctx.restore();
      return;
    }

    // Draw Orbital Charging Stations & Tether Energy Beams
    for (const st of this.stations) {
      ctx.save();
      ctx.translate(st.x, st.y);

      const zoneAlpha = st.docked ? 0.24 : 0.1 + Math.sin(st.pulse) * 0.04;
      ctx.fillStyle = `rgba(34, 211, 238, ${zoneAlpha})`;
      ctx.beginPath();
      ctx.arc(0, 0, st.r, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = st.docked ? '#22d3ee' : 'rgba(56, 189, 248, 0.55)';
      ctx.lineWidth = st.docked ? 2.5 : 1.5;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.arc(0, 0, st.r, st.rot, st.rot + Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Rotating Docking Ring Core
      ctx.save();
      ctx.rotate(st.rot);
      ctx.fillStyle = '#0d1526';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const px = Math.cos(a) * 26;
        const py = Math.sin(a) * 26;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // 4 glowing energy pylons
      ctx.fillStyle = '#f59e0b';
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * 22, Math.sin(a) * 22, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      ctx.fillStyle = st.docked ? '#22d3ee' : '#94a3b8';
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(st.docked ? 'CHARGING' : 'DOCK PAD', 0, st.r + 15);
      ctx.restore();

      // Draw energy arc beams to docked player ship
      if (st.docked && this.screen === 'PLAYING') {
        const p = this.player;
        for (let k = 0; k < 2; k++) {
          const offsetAngle = st.rot + k * Math.PI;
          const sx = st.x + Math.cos(offsetAngle) * 22;
          const sy = st.y + Math.sin(offsetAngle) * 22;
          const midX = (sx + p.x) / 2 + (Math.random() - 0.5) * 14;
          const midY = (sy + p.y) / 2 + (Math.random() - 0.5) * 14;

          ctx.save();
          ctx.strokeStyle = k === 0 ? '#22d3ee' : '#fbbf24';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(midX, midY);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
          ctx.restore();
        }
      }
      if (this.mpEnabled && this.screen === 'PLAYING') {
        for (const allyId of st.dockedPlayerIds) {
          if (allyId === this.mpLocalPlayerId) continue;
          const ally = this.mpRemotePlayers.get(allyId);
          if (!ally || !ally.alive) continue;
          ctx.save();
          ctx.strokeStyle = '#22d3ee';
          ctx.globalAlpha = 0.65;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(st.x, st.y);
          ctx.lineTo(ally.x, ally.y);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    for (const r of this.rings) {
      ctx.globalAlpha = Math.max(0, r.life / r.maxLife);
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.lineWidth;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Score orbs
    for (const orb of this.orbs) {
      ctx.save();
      ctx.translate(orb.x, orb.y);
      ctx.rotate(this.globalTime * 0.08);
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.moveTo(0, -5);
      ctx.lineTo(5, 0);
      ctx.lineTo(0, 5);
      ctx.lineTo(-5, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Power-ups
    for (const pw of this.powerups) {
      const scale = 1 + Math.sin(pw.pulse) * 0.1;
      const palette: Record<PowerupKind, { col: string; label: string }> = {
        triple: { col: '#f59e0b', label: '3X' },
        rapid: { col: '#38bdf8', label: 'RF' },
        shield: { col: '#38bdf8', label: 'SH' },
        heal: { col: '#10b981', label: '+' },
      };
      const cfg = palette[pw.kind];
      ctx.save();
      ctx.translate(pw.x, pw.y);
      ctx.scale(scale, scale);

      ctx.globalAlpha = 0.22;
      ctx.fillStyle = cfg.col;
      ctx.beginPath();
      ctx.arc(0, 0, pw.r + 7, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = 1;
      ctx.fillStyle = '#0d1321';
      ctx.strokeStyle = cfg.col;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, pw.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 11px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cfg.label, 0, 0.5);
      ctx.restore();
    }

    // Remote Co-Op Teammate Shots
    if (this.mpEnabled) {
      for (const rs of this.mpRemoteShots) {
        ctx.save();
        ctx.translate(rs.x, rs.y);
        const ang = Math.atan2(rs.vy, rs.vx) + Math.PI / 2;
        ctx.rotate(ang);
        ctx.fillStyle = rs.color;
        ctx.globalAlpha = 0.22;
        ctx.fillRect(-rs.width * 1.3, -rs.length * 0.6, rs.width * 2.6, rs.length * 1.2);
        ctx.globalAlpha = 0.72;
        ctx.fillStyle = rs.isMissile ? '#f59e0b' : '#e0f2fe';
        ctx.fillRect(-rs.width / 2, -rs.length / 2, rs.width, rs.length);
        ctx.restore();
      }
    }

    // Player Bullets
    for (const b of this.bullets) {
      ctx.save();
      ctx.translate(b.x, b.y);
      const ang = Math.atan2(b.vy, b.vx) + Math.PI / 2;
      ctx.rotate(ang);

      ctx.fillStyle = b.color;
      ctx.globalAlpha = 0.28;
      ctx.fillRect(-b.width * 1.4, -b.length * 0.65, b.width * 2.8, b.length * 1.3);

      ctx.globalAlpha = 1;
      ctx.fillStyle = b.isMissile ? '#f59e0b' : '#ffffff';
      ctx.fillRect(-b.width / 2, -b.length / 2, b.width, b.length);
      ctx.restore();
    }

    // Enemy Bullets
    for (const eb of this.enemyBullets) {
      ctx.save();
      if (eb.isRail) {
        ctx.translate(eb.x, eb.y);
        ctx.rotate(Math.atan2(eb.vy, eb.vx) + Math.PI / 2);
        ctx.fillStyle = eb.color;
        ctx.globalAlpha = 0.35;
        ctx.fillRect(-5, -16, 10, 32);
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#fff1f2';
        ctx.fillRect(-2.2, -13, 4.4, 26);
      } else {
        ctx.fillStyle = eb.color;
        ctx.globalAlpha = 0.32;
        ctx.beginPath();
        ctx.arc(eb.x, eb.y, eb.r + 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(eb.x, eb.y, eb.r * 0.62, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Player Orbital Beams (Lv 4 Special)
    for (const pb of this.playerBeams) {
      const alpha = Math.min(1, pb.life / 12);
      ctx.save();
      ctx.globalAlpha = alpha * 0.35;
      ctx.fillStyle = pb.color;
      ctx.fillRect(pb.x - pb.width * 0.65, 0, pb.width * 1.3, pb.y);
      ctx.globalAlpha = alpha * 0.92;
      ctx.fillStyle = '#fef9c3';
      ctx.fillRect(pb.x - pb.width * 0.28, 0, pb.width * 0.56, pb.y);
      ctx.restore();
    }

    // Boss Laser & Beam Hazards
    for (const bh of this.beamHazards) {
      ctx.save();
      ctx.translate(bh.x, bh.y);
      ctx.rotate(bh.angle - Math.PI / 2);
      if (bh.telegraph > 0) {
        const blink = 0.25 + Math.abs(Math.sin(this.globalTime * 0.3)) * 0.45;
        ctx.fillStyle = bh.color;
        ctx.globalAlpha = blink * 0.2;
        ctx.fillRect(-bh.width / 2, 0, bh.width, bh.length);
        ctx.strokeStyle = bh.color;
        ctx.globalAlpha = blink;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, bh.length);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        ctx.globalAlpha = 0.45;
        ctx.fillStyle = bh.color;
        ctx.fillRect(-bh.width * 0.65, 0, bh.width * 1.3, bh.length);
        ctx.globalAlpha = 0.95;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(-bh.width * 0.24, 0, bh.width * 0.48, bh.length);
      }
      ctx.restore();
    }

    // Special Hazards (Cryo Shatter Warheads & Proximity Void Mines)
    for (const sh of this.specialHazards) {
      ctx.save();
      ctx.translate(sh.x, sh.y);
      const pulse = 1 + Math.sin(sh.pulse) * 0.14;
      ctx.scale(pulse, pulse);
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = sh.color;
      ctx.beginPath();
      ctx.arc(0, 0, sh.r + 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#0d1321';
      ctx.strokeStyle = sh.color;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, sh.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = sh.kind === 'cryo_bomb' ? '#e0f2fe' : '#f43f5e';
      ctx.beginPath();
      ctx.arc(0, 0, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Enemies (with level-changing faction liveries & 6 unique Boss classes)
    for (const e of this.enemies) {
      if (e.kind === 'sniper' && e.chargeTimer > 0) {
        ctx.save();
        ctx.strokeStyle = `rgba(239, 68, 68, ${0.35 + (1 - e.chargeTimer / 42) * 0.55})`;
        ctx.lineWidth = e.chargeTimer < 12 ? 2.5 : 1.2;
        ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.moveTo(e.x, e.y + 12);
        ctx.lineTo(e.x + Math.cos(e.aimAngle) * 900, e.y + Math.sin(e.aimAngle) * 900);
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      ctx.translate(e.x, e.y);
      const hitFlash = e.flash > 0;
      const frozen = e.freezeTimer > 0;
      const hullFill = hitFlash ? '#ffffff' : frozen ? '#0e7490' : e.hullColor;
      const accentStroke = frozen ? '#a5f3fc' : e.accentColor;

      if (e.kind === 'asteroid' && e.pts) {
        ctx.rotate(e.rot);
        ctx.beginPath();
        e.pts.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
        ctx.closePath();
        ctx.fillStyle = hitFlash ? '#f8fafc' : e.hullColor;
        ctx.strokeStyle = hitFlash ? '#ffffff' : frozen ? '#a5f3fc' : '#64748b';
        ctx.lineWidth = 2;
        ctx.fill();
        ctx.stroke();
      } else if (e.kind === 'scout') {
        ctx.beginPath();
        ctx.moveTo(0, 19);
        ctx.lineTo(17, -11);
        ctx.lineTo(5, -5);
        ctx.lineTo(0, -14);
        ctx.lineTo(-5, -5);
        ctx.lineTo(-17, -11);
        ctx.closePath();
        ctx.fillStyle = hullFill;
        ctx.strokeStyle = accentStroke;
        ctx.lineWidth = 1.9;
        ctx.fill();
        ctx.stroke();
      } else if (e.kind === 'interceptor') {
        ctx.beginPath();
        ctx.moveTo(0, 19);
        ctx.lineTo(17, -2);
        ctx.lineTo(7, -16);
        ctx.lineTo(-7, -16);
        ctx.lineTo(-17, -2);
        ctx.closePath();
        ctx.fillStyle = hullFill;
        ctx.strokeStyle = accentStroke;
        ctx.lineWidth = 1.9;
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = accentStroke;
        ctx.fillRect(-10, -4, 4, 7);
        ctx.fillRect(6, -4, 4, 7);
      } else if (e.kind === 'sniper') {
        ctx.beginPath();
        ctx.moveTo(0, 23);
        ctx.lineTo(11, 4);
        ctx.lineTo(20, -14);
        ctx.lineTo(6, -18);
        ctx.lineTo(-6, -18);
        ctx.lineTo(-20, -14);
        ctx.lineTo(-11, 4);
        ctx.closePath();
        ctx.fillStyle = hullFill;
        ctx.strokeStyle = accentStroke;
        ctx.lineWidth = 2;
        ctx.fill();
        ctx.stroke();
      } else if (e.kind === 'cruiser') {
        ctx.beginPath();
        ctx.moveTo(0, 28);
        ctx.lineTo(28, 6);
        ctx.lineTo(22, -24);
        ctx.lineTo(-22, -24);
        ctx.lineTo(-28, 6);
        ctx.closePath();
        ctx.fillStyle = hullFill;
        ctx.strokeStyle = accentStroke;
        ctx.lineWidth = 2.4;
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = accentStroke;
        ctx.fillRect(-8, -6, 16, 8);

        ctx.fillStyle = '#0f172a';
        ctx.fillRect(-24, -34, 48, 5);
        ctx.fillStyle = accentStroke;
        ctx.fillRect(-24, -34, 48 * Math.max(0, e.hp / e.maxHp), 5);
      } else if (e.kind === 'boss') {
        const enraged = e.hp <= e.maxHp * 0.5;
        const bossStyle = e.bossId ?? 'salvage_titan';
        const strokeCol = hitFlash ? '#ffffff' : enraged ? '#ef4444' : e.accentColor;

        if (bossStyle === 'crimson_viper') {
          // Razor swept stealth carrier
          ctx.beginPath();
          ctx.moveTo(0, 54);
          ctx.lineTo(18, 22);
          ctx.lineTo(64, -8);
          ctx.lineTo(48, -42);
          ctx.lineTo(18, -28);
          ctx.lineTo(-18, -28);
          ctx.lineTo(-48, -42);
          ctx.lineTo(-64, -8);
          ctx.lineTo(-18, 22);
          ctx.closePath();
        } else if (bossStyle === 'glacier_colossus') {
          // Hexagonal cryo armor dreadnought
          ctx.beginPath();
          ctx.moveTo(0, 52);
          ctx.lineTo(42, 32);
          ctx.lineTo(62, 0);
          ctx.lineTo(40, -40);
          ctx.lineTo(-40, -40);
          ctx.lineTo(-62, 0);
          ctx.lineTo(-42, 32);
          ctx.closePath();
        } else if (bossStyle === 'solaris_archon') {
          // Multi-fin radiant solar flagship
          ctx.beginPath();
          ctx.moveTo(0, 56);
          ctx.lineTo(24, 24);
          ctx.lineTo(66, 16);
          ctx.lineTo(42, -16);
          ctx.lineTo(54, -44);
          ctx.lineTo(14, -34);
          ctx.lineTo(-14, -34);
          ctx.lineTo(-54, -44);
          ctx.lineTo(-42, -16);
          ctx.lineTo(-66, 16);
          ctx.lineTo(-24, 24);
          ctx.closePath();
        } else if (bossStyle === 'obsidian_leviathan') {
          // Heavy wide siege battleship
          ctx.beginPath();
          ctx.moveTo(0, 48);
          ctx.lineTo(34, 42);
          ctx.lineTo(64, 18);
          ctx.lineTo(60, -34);
          ctx.lineTo(24, -48);
          ctx.lineTo(-24, -48);
          ctx.lineTo(-60, -34);
          ctx.lineTo(-64, 18);
          ctx.lineTo(-34, 42);
          ctx.closePath();
        } else if (bossStyle === 'apex_core') {
          // Octagonal singularity fortress
          ctx.beginPath();
          for (let k = 0; k < 8; k++) {
            const a = (k / 8) * Math.PI * 2 + this.globalTime * 0.015;
            const rad = k % 2 === 0 ? 58 : 42;
            const px = Math.cos(a) * rad;
            const py = Math.sin(a) * rad;
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
        } else {
          // Salvage Titan MK-I industrial ore-hauler
          ctx.beginPath();
          ctx.moveTo(0, 50);
          ctx.lineTo(30, 34);
          ctx.lineTo(60, 14);
          ctx.lineTo(54, -30);
          ctx.lineTo(20, -46);
          ctx.lineTo(-20, -46);
          ctx.lineTo(-54, -30);
          ctx.lineTo(-60, 14);
          ctx.lineTo(-30, 34);
          ctx.closePath();
        }

        ctx.fillStyle = hullFill;
        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = 3;
        ctx.fill();
        ctx.stroke();

        // Inner bridge armor
        ctx.beginPath();
        ctx.moveTo(0, 30);
        ctx.lineTo(34, 4);
        ctx.lineTo(24, -26);
        ctx.lineTo(-24, -26);
        ctx.lineTo(-34, 4);
        ctx.closePath();
        ctx.fillStyle = '#0b1120';
        ctx.fill();
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.38)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Pulsing boss core
        const pulse = 13 + Math.sin(this.globalTime * (enraged || e.specialTelegraph > 0 ? 0.3 : 0.1)) * 3;
        ctx.beginPath();
        ctx.arc(0, 0, pulse, 0, Math.PI * 2);
        ctx.fillStyle = e.specialTelegraph > 0 ? '#ef4444' : enraged ? '#ef4444' : e.accentColor;
        ctx.fill();

        ctx.fillStyle = e.accentColor;
        ctx.fillRect(-44, 10, 8, 14);
        ctx.fillRect(36, 10, 8, 14);
      }
      ctx.restore();
    }

    // Particles
    for (const pt of this.particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
    }
    ctx.globalAlpha = 1;

    // Remote Co-Op Teammates & Revive Tether
    if (this.mpEnabled && this.screen !== 'GAME_OVER') {
      const p = this.player;
      for (const rp of this.mpRemotePlayers.values()) {
        if (rp.alive) {
          // Subtle color indicator ring beneath teammate ship
          ctx.save();
          ctx.strokeStyle = rp.color;
          ctx.globalAlpha = 0.45;
          ctx.lineWidth = 1.6;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.arc(rp.x, rp.y, 26, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();

          this.drawPlayerShip(rp.x, rp.y, rp.tilt, 0.9, undefined, rp.shipId, rp.dashing);

          if (rp.shield > 0) {
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(rp.x, rp.y, 29, 0, Math.PI * 2);
            ctx.stroke();
          }

          ctx.save();
          ctx.font = '700 11px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = rp.color;
          ctx.fillText(rp.name, rp.x, rp.y + 38);
          ctx.restore();
        } else {
          // Downed teammate SOS Rescue Beacon
          const pulse = 1 + Math.sin(this.globalTime * 0.14) * 0.12;
          ctx.save();
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(rp.x, rp.y, 28 * pulse, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = '#10b981';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(
            rp.x,
            rp.y,
            34,
            -Math.PI / 2,
            -Math.PI / 2 + Math.PI * 2 * Math.max(0.02, rp.reviveProgress)
          );
          ctx.stroke();

          ctx.font = '700 10px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#fbbf24';
          ctx.fillText(`SOS · ${rp.name}`, rp.x, rp.y - 42);
          ctx.fillStyle = '#10b981';
          ctx.fillText('FLY NEAR TO REVIVE', rp.x, rp.y + 48);
          ctx.restore();

          if (this.mpReviveTargetId === rp.id && !this.mpLocalDowned) {
            ctx.save();
            ctx.strokeStyle = '#22d3ee';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(rp.x, rp.y);
            ctx.stroke();
            ctx.restore();
          }
        }
      }
    }

    // Player & Drones (or Local Downed SOS Beacon)
    if (this.screen !== 'GAME_OVER') {
      const p = this.player;
      if (this.mpEnabled && this.mpLocalDowned) {
        const pulse = 1 + Math.sin(this.globalTime * 0.14) * 0.12;
        ctx.save();
        ctx.strokeStyle = '#f43f5e';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 30 * pulse, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(
          p.x,
          p.y,
          38,
          -Math.PI / 2,
          -Math.PI / 2 + Math.PI * 2 * Math.max(0.02, this.mpLocalReviveProgress)
        );
        ctx.stroke();

        ctx.font = '700 12px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#fda4af';
        ctx.fillText('SHIP DOWN · SOS BEACON', p.x, p.y - 46);
        ctx.fillStyle = '#94a3b8';
        ctx.fillText('WAIT FOR SQUADRON REVIVE', p.x, p.y + 54);
        ctx.restore();
      } else {
        for (const ai of p.afterimages) {
          this.drawPlayerShip(ai.x, ai.y, ai.tilt, (ai.life / ai.maxLife) * 0.4, '#38bdf8');
        }

        for (let d = 0; d < p.droneCount; d++) {
          const side = d === 0 ? -1 : 1;
          const dx = p.x + side * 42;
          const dy = p.y + 8 + Math.sin(this.globalTime * 0.08 + d * 2) * 5;
          ctx.save();
          ctx.translate(dx, dy);
          ctx.beginPath();
          ctx.moveTo(0, -10);
          ctx.lineTo(8, 7);
          ctx.lineTo(0, 4);
          ctx.lineTo(-8, 7);
          ctx.closePath();
          ctx.fillStyle = '#0f172a';
          ctx.strokeStyle = '#10b981';
          ctx.lineWidth = 2;
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }

        const blink = p.invulnTimer > 0 && Math.floor(this.globalTime / 3) % 2 === 0;
        if (!blink) {
          this.drawPlayerShip(p.x, p.y, p.tilt);
        }

        if (p.shield > 0) {
          ctx.strokeStyle = `rgba(56, 189, 248, ${0.32 + Math.sin(this.globalTime * 0.1) * 0.14})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 28, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }

    // Floating Texts
    for (const ft of this.floatingTexts) {
      ctx.globalAlpha = Math.max(0, ft.life / ft.maxLife);
      ctx.font = `700 ${ft.size}px "Barlow Condensed", sans-serif`;
      ctx.fillStyle = ft.color;
      ctx.textAlign = 'center';
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';

    // Sector Banner
    if (this.bannerText) {
      const fade = Math.min(1, this.bannerText.life / 25, (this.bannerText.maxLife - this.bannerText.life) / 14);
      ctx.save();
      ctx.globalAlpha = Math.max(0, fade);
      ctx.fillStyle = 'rgba(5, 8, 17, 0.72)';
      ctx.fillRect(0, ARENA_H * 0.34, ARENA_W, 84);
      ctx.fillStyle = this.bannerText.color;
      ctx.fillRect(0, ARENA_H * 0.34, ARENA_W, 2);
      ctx.fillRect(0, ARENA_H * 0.34 + 82, ARENA_W, 2);

      ctx.textAlign = 'center';
      ctx.font = '800 34px "Barlow Condensed", sans-serif';
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(this.bannerText.title, ARENA_W / 2, ARENA_H * 0.34 + 38);

      ctx.font = '600 13px "JetBrains Mono", monospace';
      ctx.fillStyle = this.bannerText.color;
      ctx.fillText(this.bannerText.subtitle, ARENA_W / 2, ARENA_H * 0.34 + 62);
      ctx.restore();
    }

    if (this.damageFlash > 0) {
      ctx.fillStyle = `rgba(239, 68, 68, ${this.damageFlash})`;
      ctx.fillRect(0, 0, ARENA_W, ARENA_H);
    }
    if (this.novaFlash > 0) {
      ctx.fillStyle = `rgba(56, 189, 248, ${this.novaFlash})`;
      ctx.fillRect(0, 0, ARENA_W, ARENA_H);
    }

    ctx.restore();
  }

  private loop = (now: number): void => {
    const dt = Math.min((now - this.lastTime) / 16.6667, 2.2);
    this.lastTime = now;
    this.update(dt);
    this.draw();
    this.rafId = requestAnimationFrame(this.loop);
  };
}
