import type { MissionSpec, PlayerSpecialId } from './missions';
import type { ShipId } from './types';

export const MP_MAX_PLAYERS = 4;
export const MP_COLORS = ['#38bdf8', '#f59e0b', '#10b981', '#a78bfa'] as const;

export type MpRoomPhase = 'LOBBY' | 'PLAYING' | 'WAVE_SHOP' | 'GAME_OVER';

export interface MpPlayerSnapshot {
  id: string;
  name: string;
  color: string;
  shipId: ShipId;
  isHost: boolean;
  ready: boolean;
  nextWaveReady: boolean;
  x: number;
  y: number;
  tilt: number;
  dashing: boolean;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  alive: boolean;
  reviveProgress: number; // 0..1
  score: number;
  kills: number;
  connected: boolean;
}

export interface MpEnemySnapshot {
  id: number;
  kind: 'asteroid' | 'scout' | 'interceptor' | 'sniper' | 'cruiser' | 'boss';
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  hp: number;
  maxHp: number;
  rot: number;
  aimAngle: number;
  chargeTimer: number;
  specialTelegraph: number;
  freezeTimer: number;
  flash: number;
  points: number;
  bossName?: string;
  bossId?: MissionSpec['bossId'];
  hullColor: string;
  accentColor: string;
}

export interface MpStationSnapshot {
  id: number;
  x: number;
  y: number;
  targetY: number;
  r: number;
  stayTimer: number;
  dockedPlayerIds: string[];
}

export interface MpEnemyBulletSpawn {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  color: string;
  isRail?: boolean;
}

export interface MpBeamSpawn {
  x: number;
  y: number;
  angle: number;
  width: number;
  length: number;
  telegraph: number;
  active: number;
  color: string;
}

export interface MpSpecialHazardSpawn {
  kind: 'cryo_bomb' | 'void_mine';
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  timer: number;
  color: string;
}

export interface MpPlayerShot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  length: number;
  width: number;
  isMissile?: boolean;
}

export interface MpRoomSnapshot {
  code: string;
  phase: MpRoomPhase;
  wave: number;
  waveKills: number;
  waveTarget: number;
  teamScore: number;
  hostId: string;
  bossTelegraph: string | null;
  players: MpPlayerSnapshot[];
  enemies: MpEnemySnapshot[];
  stations: MpStationSnapshot[];
}

export interface MpTickPayload {
  wave: number;
  waveKills: number;
  waveTarget: number;
  teamScore: number;
  bossTelegraph: string | null;
  players: MpPlayerSnapshot[];
  enemies: MpEnemySnapshot[];
  stations: MpStationSnapshot[];
}

export type ClientToServerMessage =
  | { type: 'room:create'; name: string; shipId: ShipId; maxHp: number; maxShield: number }
  | { type: 'room:join'; code: string; name: string; shipId: ShipId; maxHp: number; maxShield: number }
  | { type: 'room:leave' }
  | { type: 'room:update_loadout'; name?: string; shipId: ShipId; maxHp: number; maxShield: number }
  | { type: 'room:toggle_ready'; ready: boolean }
  | { type: 'room:start' }
  | { type: 'room:next_wave_ready'; ready: boolean }
  | { type: 'room:force_next_wave' }
  | { type: 'room:rematch' }
  | {
      type: 'player:state';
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
    }
  | { type: 'player:fire'; shots: MpPlayerShot[] }
  | { type: 'player:special'; specialId: PlayerSpecialId; name: string; color: string; x: number; y: number }
  | { type: 'player:revive_pulse'; targetId: string; delta: number }
  | { type: 'enemy:hit'; enemyId: number; damage: number }
  | { type: 'ping'; ts: number };

export type ServerToClientMessage =
  | { type: 'room:welcome'; playerId: string; room: MpRoomSnapshot }
  | { type: 'room:state'; room: MpRoomSnapshot }
  | { type: 'room:tick'; payload: MpTickPayload }
  | { type: 'room:error'; message: string }
  | { type: 'room:banner'; title: string; subtitle: string; color: string }
  | { type: 'room:enemy_bullets'; bullets: MpEnemyBulletSpawn[] }
  | { type: 'room:boss_beams'; beams: MpBeamSpawn[] }
  | { type: 'room:special_hazards'; hazards: MpSpecialHazardSpawn[] }
  | {
      type: 'room:enemy_destroyed';
      id: number;
      kind: MpEnemySnapshot['kind'];
      x: number;
      y: number;
      r: number;
      color: string;
      byPlayerId: string;
      points: number;
    }
  | {
      type: 'room:special_fx';
      playerId: string;
      specialId: PlayerSpecialId;
      name: string;
      color: string;
      x: number;
      y: number;
    }
  | { type: 'room:revived'; targetId: string; byId: string; x: number; y: number }
  | { type: 'player:shots'; playerId: string; shots: MpPlayerShot[] }
  | { type: 'pong'; ts: number };
