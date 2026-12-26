export type GameScreen =
  | 'TITLE_MENU'
  | 'HANGAR'
  | 'MP_LOBBY'
  | 'PLAYING'
  | 'WAVE_SHOP'
  | 'PAUSED'
  | 'GAME_OVER';

export type ShipId = 'vanguard' | 'phantom' | 'aegis' | 'solaris' | 'tempest' | 'valkyrie';

export interface ShipSpec {
  id: ShipId;
  name: string;
  role: string;
  trait: string;
  description: string;
  accentColor: string;
  hullColor: string;
  trimColor: string;
  baseHp: number;
  baseShield: number;
  baseSpeed: number;
  fireDelay: number;
  damage: number;
  dashCooldown: number;
  startsWithDrone: boolean;
  startsWithMissiles: boolean;
  naturalSpread: boolean;
  piercing: boolean;
  novaMult: number;
  chargeEfficiency: number;
  stats: {
    firepower: number; // 1-10
    speed: number; // 1-10
    armor: number; // 1-10
    handling: number; // 1-10
  };
}

export interface PermanentUpgrades {
  weapon: number; // Laser Damage (0..5)
  speed: number; // Ship Speed (0..5)
  hull: number; // Max Health (0..5)
  shield: number; // Extra Shield Pips (0..5)
  dash: number; // Hyper-Dash Recharge (0..5)
}

export type UpgradeKey = keyof PermanentUpgrades;

export interface PilotProfile {
  highScore: number;
  bestWave: number;
  bankedScore: number;
  totalKills: number;
  runsPlayed: number;
  selectedShip: ShipId;
  upgrades: PermanentUpgrades;
  autoFire: boolean;
  muted: boolean;
}

export interface PermanentUpgradeDef {
  key: UpgradeKey;
  name: string;
  shortLabel: string;
  description: string;
  maxLevel: number;
  baseCost: number;
  costStep: number;
  effectPerLevel: string;
  accent: 'amber' | 'sky' | 'emerald' | 'indigo';
}

export type TacticalModuleId = 'wingman_drone' | 'homing_missiles' | 'hull_repair' | 'shield_refill';

export interface TacticalModuleDef {
  id: TacticalModuleId;
  name: string;
  description: string;
  cost: number;
}

export interface BossHudInfo {
  name: string;
  hp: number;
  maxHp: number;
  phase: 1 | 2;
}

export interface RunSummary {
  score: number;
  totalScoreEarned: number;
  highScore: number;
  isNewBest: boolean;
  waveReached: number;
  enemiesDestroyed: number;
  bossesDefeated: number;
  scoreSpentInShop: number;
  maxCombo: number;
  shipUsed: ShipId;
}

export interface HudSnapshot {
  score: number;
  totalScoreEarned: number;
  highScore: number;
  wave: number;
  waveKills: number;
  waveTarget: number;
  combo: number;
  maxCombo: number;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  energy: number; // 0..100 Reactor Energy
  isChargingInArena: boolean;
  dashReadyRatio: number; // 0..1
  novaCharge: number; // 0..100
  tripleSeconds: number;
  rapidSeconds: number;
  droneCount: number;
  homingLevel: number;
  boss: BossHudInfo | null;
  enemiesDestroyed: number;
  bossesDefeated: number;
  missionCode: string;
  missionTitle: string;
  sectorName: string;
  factionName: string;
  bossSpecialName: string;
  bossTelegraph: string | null;
  playerSpecialName: string;
  playerSpecialDesc: string;
}
