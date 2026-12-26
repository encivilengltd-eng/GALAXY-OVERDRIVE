import type { Timestamp } from 'firebase/firestore';
import type { PermanentUpgrades, ShipId } from './types';

export const WALL_LIMITS = {
  maxCallsignLength: 16,
  maxMessageLength: 240,
  maxRoomCodeLength: 6,
  maxScore: 10_000_000,
  minWave: 1,
  maxWave: 999,
  maxKills: 1_000_000,
  maxTotalKills: 10_000_000,
  maxBossesDefeated: 10_000,
  maxRunsPlayed: 1_000_000,
  maxUpgradeLevel: 5,
  maxQueryLimit: 50,
} as const;

export const VALID_SHIP_IDS: readonly ShipId[] = [
  'vanguard',
  'phantom',
  'aegis',
  'solaris',
  'tempest',
  'valkyrie',
] as const;

const VALID_SHIP_SET: ReadonlySet<string> = new Set(VALID_SHIP_IDS);
export const ROOM_CODE_REGEX = /^[A-Z0-9]*$/;

export interface PilotScoreDoc {
  ownerId: string;
  callsign: string;
  shipId: ShipId;
  score: number;
  wave: number;
  kills: number;
  bossesDefeated: number;
  visibility: 'public';
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface WallPostDoc {
  id: string;
  authorId: string;
  authorName: string;
  shipId: ShipId;
  message: string;
  bestScore: number;
  bestWave: number;
  roomCode: string;
  visibility: 'public';
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface PrivatePilotProfileDoc {
  ownerId: string;
  callsign: string;
  selectedShip: ShipId;
  highScore: number;
  bestWave: number;
  bankedScore: number;
  totalKills: number;
  runsPlayed: number;
  upgrades: PermanentUpgrades;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export function clampInt(value: unknown, min: number, max: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return min;
  return Math.max(min, Math.min(max, Math.floor(num)));
}

export function sanitizeShipId(value: unknown): ShipId {
  if (typeof value === 'string' && VALID_SHIP_SET.has(value)) {
    return value as ShipId;
  }
  return 'vanguard';
}

export function sanitizeWallCallsign(raw: string, fallback = 'Commander'): string {
  const cleaned = raw.replace(/[\r\n\t<>]/g, '').trim().slice(0, WALL_LIMITS.maxCallsignLength);
  return cleaned.length > 0 ? cleaned : fallback;
}

export function sanitizeWallMessage(raw: string): string {
  return raw
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim()
    .slice(0, WALL_LIMITS.maxMessageLength);
}

export function sanitizeWallRoomCode(raw: string): string {
  return raw
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase()
    .slice(0, WALL_LIMITS.maxRoomCodeLength);
}

export function sanitizeUpgrades(upgrades: Partial<PermanentUpgrades> | undefined): PermanentUpgrades {
  return {
    weapon: clampInt(upgrades?.weapon, 0, WALL_LIMITS.maxUpgradeLevel),
    speed: clampInt(upgrades?.speed, 0, WALL_LIMITS.maxUpgradeLevel),
    hull: clampInt(upgrades?.hull, 0, WALL_LIMITS.maxUpgradeLevel),
    shield: clampInt(upgrades?.shield, 0, WALL_LIMITS.maxUpgradeLevel),
    dash: clampInt(upgrades?.dash, 0, WALL_LIMITS.maxUpgradeLevel),
  };
}

export function formatRelativeTime(ts: Timestamp | null): string {
  if (!ts || typeof ts.toMillis !== 'function') return 'Just now';
  const diffMs = Date.now() - ts.toMillis();
  const sec = Math.max(0, Math.floor(diffMs / 1000));
  if (sec < 45) return 'Just now';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(ts.toMillis()).toLocaleDateString();
}
