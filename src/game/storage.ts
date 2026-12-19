import { PilotProfile, ShipId, UpgradeKey } from './types';

const STORAGE_KEY = 'galaxy_overdrive_profile_v3';

const VALID_SHIPS: ReadonlySet<string> = new Set([
  'vanguard',
  'phantom',
  'aegis',
  'solaris',
  'tempest',
  'valkyrie',
]);

export const DEFAULT_PROFILE: PilotProfile = {
  highScore: 0,
  bestWave: 1,
  bankedScore: 0,
  totalKills: 0,
  runsPlayed: 0,
  selectedShip: 'vanguard',
  upgrades: {
    weapon: 0,
    speed: 0,
    hull: 0,
    shield: 0,
    dash: 0,
  },
  autoFire: false,
  muted: false,
};

export function loadProfile(): PilotProfile {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PROFILE, upgrades: { ...DEFAULT_PROFILE.upgrades } };
    const parsed = JSON.parse(raw) as Partial<PilotProfile>;
    const ship: ShipId =
      typeof parsed.selectedShip === 'string' && VALID_SHIPS.has(parsed.selectedShip)
        ? (parsed.selectedShip as ShipId)
        : 'vanguard';
    return {
      highScore: Math.max(0, Number(parsed.highScore) || 0),
      bestWave: Math.max(1, Number(parsed.bestWave) || 1),
      bankedScore: Math.max(0, Number(parsed.bankedScore) || 0),
      totalKills: Math.max(0, Number(parsed.totalKills) || 0),
      runsPlayed: Math.max(0, Number(parsed.runsPlayed) || 0),
      selectedShip: ship,
      upgrades: {
        weapon: clampInt(parsed.upgrades?.weapon, 0, 5),
        speed: clampInt(parsed.upgrades?.speed, 0, 5),
        hull: clampInt(parsed.upgrades?.hull, 0, 5),
        shield: clampInt(parsed.upgrades?.shield, 0, 5),
        dash: clampInt(parsed.upgrades?.dash, 0, 5),
      },
      autoFire: Boolean(parsed.autoFire),
      muted: Boolean(parsed.muted),
    };
  } catch {
    return { ...DEFAULT_PROFILE, upgrades: { ...DEFAULT_PROFILE.upgrades } };
  }
}

export function saveProfile(profile: PilotProfile): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage failures
  }
}

export function getUpgradeCost(baseCost: number, costStep: number, currentLevel: number): number {
  return Math.round(baseCost + currentLevel * costStep + currentLevel * currentLevel * 120);
}

export function clampUpgradeLevel(profile: PilotProfile, key: UpgradeKey): number {
  return clampInt(profile.upgrades[key], 0, 5);
}

function clampInt(val: unknown, min: number, max: number): number {
  const n = Math.floor(Number(val) || 0);
  return Math.max(min, Math.min(max, n));
}
