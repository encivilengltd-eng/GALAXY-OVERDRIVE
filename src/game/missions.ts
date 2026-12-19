export type EnemySpecialId =
  | 'thermal_cutter'
  | 'rail_crossfire'
  | 'cryo_shatter'
  | 'solar_beam'
  | 'void_mines'
  | 'quantum_vortex';

export type PlayerSpecialId =
  | 'emp_shockwave'
  | 'rail_salvo'
  | 'cryo_stasis'
  | 'orbital_beam'
  | 'cluster_barrage'
  | 'singularity_overdrive';

export interface MissionSpec {
  level: number;
  missionCode: string;
  missionTitle: string;
  sectorName: string;
  briefing: string;
  factionName: string;
  enemyHullColor: string;
  enemyAccentColor: string;
  backdropTint: string;
  backdropSecondary: string;
  horizonColor: string;
  bossId: 'salvage_titan' | 'crimson_viper' | 'glacier_colossus' | 'solaris_archon' | 'obsidian_leviathan' | 'apex_core';
  bossName: string;
  bossSpecialId: EnemySpecialId;
  bossSpecialName: string;
  bossSpecialTelegraph: string;
  playerSpecialId: PlayerSpecialId;
  playerSpecialName: string;
  playerSpecialDesc: string;
  enemyMix: {
    asteroid: number;
    scout: number;
    interceptor: number;
    sniper: number;
    cruiser: number;
  };
}

export const MISSION_SPECS: MissionSpec[] = [
  {
    level: 1,
    missionCode: 'OP-01 · LOW ORBIT',
    missionTitle: 'Operation Iron Sweep',
    sectorName: 'Earth Geosynchronous Debris Belt',
    briefing: 'Rogue salvage raiders have seized orbital relay lanes. Clear the belt and disable their ore-hauler flagship.',
    factionName: 'Orbital Salvage Syndicate',
    enemyHullColor: '#78350f',
    enemyAccentColor: '#f59e0b',
    backdropTint: 'rgba(56, 189, 248, 0.05)',
    backdropSecondary: 'rgba(245, 158, 11, 0.04)',
    horizonColor: 'rgba(14, 165, 233, 0.16)',
    bossId: 'salvage_titan',
    bossName: 'SALVAGE TITAN MK-I',
    bossSpecialId: 'thermal_cutter',
    bossSpecialName: 'Dual Thermal Cutter Sweep',
    bossSpecialTelegraph: 'THERMAL CUTTER CHARGING',
    playerSpecialId: 'emp_shockwave',
    playerSpecialName: 'EMP Shockwave',
    playerSpecialDesc: 'Clears hostile fire and blasts nearby raiders with an electromagnetic ring.',
    enemyMix: { asteroid: 0.3, scout: 0.45, interceptor: 0.25, sniper: 0, cruiser: 0 },
  },
  {
    level: 2,
    missionCode: 'OP-02 · LUNAR RELAY',
    missionTitle: 'Operation Blackout',
    sectorName: 'Mare Tranquillitatis Defense Grid',
    briefing: 'Stealth Crimson delta squadrons are jamming lunar comms. Watch for sniper lock-ons and flank sweeps.',
    factionName: 'Crimson Vanguard',
    enemyHullColor: '#881337',
    enemyAccentColor: '#fb7185',
    backdropTint: 'rgba(244, 63, 94, 0.045)',
    backdropSecondary: 'rgba(148, 163, 184, 0.04)',
    horizonColor: 'rgba(225, 29, 72, 0.14)',
    bossId: 'crimson_viper',
    bossName: 'CRIMSON VIPER CARRIER',
    bossSpecialId: 'rail_crossfire',
    bossSpecialName: 'Locked Railgun Crossfire',
    bossSpecialTelegraph: 'RAILGUN TARGET LOCK DETECTED',
    playerSpecialId: 'rail_salvo',
    playerSpecialName: 'Rail-Salvo Strike',
    playerSpecialDesc: 'Clears bullets and launches 7 piercing supersonic rail-lances forward.',
    enemyMix: { asteroid: 0.14, scout: 0.3, interceptor: 0.34, sniper: 0.14, cruiser: 0.08 },
  },
  {
    level: 3,
    missionCode: 'OP-03 · ICE RINGS',
    missionTitle: 'Operation Frostbreaker',
    sectorName: 'Saturnian C-Ring Cryo Field',
    briefing: 'Cryo-Armada vessels use shattered ice shards to trap interceptors. Evade splitting cryo shells.',
    factionName: 'Cryo-Armada',
    enemyHullColor: '#0e7490',
    enemyAccentColor: '#67e8f9',
    backdropTint: 'rgba(34, 211, 238, 0.06)',
    backdropSecondary: 'rgba(186, 230, 253, 0.04)',
    horizonColor: 'rgba(6, 182, 212, 0.16)',
    bossId: 'glacier_colossus',
    bossName: 'GLACIER COLOSSUS',
    bossSpecialId: 'cryo_shatter',
    bossSpecialName: 'Cryo Shatter Detonation',
    bossSpecialTelegraph: 'CRYO SHATTER WARHEAD INBOUND',
    playerSpecialId: 'cryo_stasis',
    playerSpecialName: 'Cryo-Stasis Pulse',
    playerSpecialDesc: 'Freezes surviving hostiles in place for 3.5s while shattering weak shields.',
    enemyMix: { asteroid: 0.2, scout: 0.2, interceptor: 0.28, sniper: 0.16, cruiser: 0.16 },
  },
  {
    level: 4,
    missionCode: 'OP-04 · CORONA FRINGE',
    missionTitle: 'Operation Sunflare',
    sectorName: 'Inner Helios Solar Flare Zone',
    briefing: 'Solar radiation boosts thermal weapons. Dodge vertical plasma columns when warning lanes ignite.',
    factionName: 'Helios Zealot Fleet',
    enemyHullColor: '#92400e',
    enemyAccentColor: '#fde047',
    backdropTint: 'rgba(245, 158, 11, 0.075)',
    backdropSecondary: 'rgba(239, 68, 68, 0.045)',
    horizonColor: 'rgba(251, 191, 36, 0.2)',
    bossId: 'solaris_archon',
    bossName: 'SOLARIS ARCHON',
    bossSpecialId: 'solar_beam',
    bossSpecialName: 'Helios Corona Beam',
    bossSpecialTelegraph: 'SOLAR CORONA BEAM IMMINENT',
    playerSpecialId: 'orbital_beam',
    playerSpecialName: 'Solar Orbital Beam',
    playerSpecialDesc: 'Projects an intense thermal plasma column slicing straight through armor.',
    enemyMix: { asteroid: 0.1, scout: 0.22, interceptor: 0.28, sniper: 0.2, cruiser: 0.2 },
  },
  {
    level: 5,
    missionCode: 'OP-05 · TITAN SHIPYARD',
    missionTitle: 'Operation Siegebreaker',
    sectorName: 'Titan Orbital Heavy Drydock',
    briefing: 'Obsidian siege warships deploy magnetic proximity mines and heavy escorts. Stay mobile between detonations.',
    factionName: 'Obsidian Siege Armada',
    enemyHullColor: '#312e81',
    enemyAccentColor: '#a78bfa',
    backdropTint: 'rgba(99, 102, 241, 0.065)',
    backdropSecondary: 'rgba(244, 63, 94, 0.04)',
    horizonColor: 'rgba(139, 92, 246, 0.16)',
    bossId: 'obsidian_leviathan',
    bossName: 'OBSIDIAN LEVIATHAN',
    bossSpecialId: 'void_mines',
    bossSpecialName: 'Graviton Minefield Barrage',
    bossSpecialTelegraph: 'PROXIMITY VOID MINES DEPLOYED',
    playerSpecialId: 'cluster_barrage',
    playerSpecialName: 'Cluster Missile Barrage',
    playerSpecialDesc: 'Fires a swarm of 12 autonomous warheads locking onto every target.',
    enemyMix: { asteroid: 0.08, scout: 0.18, interceptor: 0.26, sniper: 0.24, cruiser: 0.24 },
  },
  {
    level: 6,
    missionCode: 'OP-06 · EVENT HORIZON',
    missionTitle: 'Operation Singularity',
    sectorName: 'Deep Void Quantum Rift',
    briefing: 'Apex command ships guard the rift core with rotating spiral streams and gravitational surges.',
    factionName: 'Apex Quantum Fleet',
    enemyHullColor: '#1e293b',
    enemyAccentColor: '#38bdf8',
    backdropTint: 'rgba(14, 165, 233, 0.065)',
    backdropSecondary: 'rgba(168, 85, 247, 0.055)',
    horizonColor: 'rgba(56, 189, 248, 0.18)',
    bossId: 'apex_core',
    bossName: 'APEX SINGULARITY CORE',
    bossSpecialId: 'quantum_vortex',
    bossSpecialName: 'Quantum Spiral Vortex',
    bossSpecialTelegraph: 'QUANTUM SINGULARITY SURGE',
    playerSpecialId: 'singularity_overdrive',
    playerSpecialName: 'Singularity Overdrive',
    playerSpecialDesc: 'Crushes hostiles in a dual-ring collapse and triggers brief Overdrive fire.',
    enemyMix: { asteroid: 0.06, scout: 0.18, interceptor: 0.24, sniper: 0.26, cruiser: 0.26 },
  },
];

export function getMissionSpec(wave: number): MissionSpec {
  const idx = (Math.max(1, wave) - 1) % MISSION_SPECS.length;
  const cycle = Math.floor((Math.max(1, wave) - 1) / MISSION_SPECS.length);
  const base = MISSION_SPECS[idx];
  if (cycle === 0) return base;
  return {
    ...base,
    level: wave,
    missionCode: `OP-${String(wave).padStart(2, '0')} · TIER ${cycle + 1}`,
    missionTitle: `${base.missionTitle} II`,
    bossName: `${base.bossName} MK-${cycle + 1}`,
  };
}
