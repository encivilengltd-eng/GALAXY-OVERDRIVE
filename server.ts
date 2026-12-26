import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import { getMissionSpec } from './src/game/missions.ts';
import type {
  ClientToServerMessage,
  MpBeamSpawn,
  MpEnemyBulletSpawn,
  MpEnemySnapshot,
  MpPlayerSnapshot,
  MpRoomPhase,
  MpRoomSnapshot,
  MpSpecialHazardSpawn,
  MpStationSnapshot,
  ServerToClientMessage,
} from './src/game/multiplayerTypes.ts';
import type { ShipId } from './src/game/types.ts';

const ARENA_W = 760;
const ARENA_H = 880;
const MP_MAX_PLAYERS = 4;
const MP_COLORS = ['#38bdf8', '#f59e0b', '#10b981', '#a78bfa'] as const;
const MAX_ROOMS = 80;
const TICK_MS = 50; // 20Hz authoritative simulation tick
const TICK_DT = (TICK_MS / 16.6667);

const VALID_SHIPS = new Set<ShipId>(['vanguard', 'phantom', 'aegis', 'solaris', 'tempest', 'valkyrie']);
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

interface ServerPlayer extends MpPlayerSnapshot {
  ws: WebSocket;
  rateCount: number;
  rateResetAt: number;
}

interface ServerEnemy extends MpEnemySnapshot {
  baseX: number;
  targetY: number;
  phase: number;
  rotSpeed: number;
  fireTimer: number;
  patternIdx: number;
  specialTimer: number;
  pts?: Array<{ x: number; y: number }>;
}

interface ServerStation extends MpStationSnapshot {
  stayTimer: number;
}

interface ServerRoom {
  code: string;
  phase: MpRoomPhase;
  wave: number;
  waveKills: number;
  waveTarget: number;
  teamScore: number;
  hostId: string;
  bossTelegraph: string | null;
  bossSpawnedThisWave: boolean;
  spawnTimer: number;
  stationSpawnTimer: number;
  nextEnemyId: number;
  nextStationId: number;
  globalTime: number;
  players: Map<string, ServerPlayer>;
  enemies: ServerEnemy[];
  stations: ServerStation[];
  createdAt: number;
  lastActivityAt: number;
}

const rooms = new Map<string, ServerRoom>();
const socketMeta = new WeakMap<WebSocket, { roomCode: string; playerId: string }>();

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 25; attempt++) {
    const bytes = crypto.randomBytes(5);
    let code = '';
    for (let i = 0; i < 5; i++) {
      code += CODE_CHARS[bytes[i] % CODE_CHARS.length];
    }
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, 6);
}

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Pilot';
  const cleaned = raw.replace(/[\r\n\t<>]/g, '').trim().slice(0, 16);
  return cleaned.length > 0 ? cleaned : 'Pilot';
}

function sanitizeCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6);
}

function sanitizeShipId(raw: unknown): ShipId {
  if (typeof raw === 'string' && VALID_SHIPS.has(raw as ShipId)) {
    return raw as ShipId;
  }
  return 'vanguard';
}

function clampNum(raw: unknown, min: number, max: number, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function send(ws: WebSocket, msg: ServerToClientMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcast(room: ServerRoom, msg: ServerToClientMessage, excludePlayerId?: string): void {
  const payload = JSON.stringify(msg);
  for (const player of room.players.values()) {
    if (excludePlayerId && player.id === excludePlayerId) continue;
    if (player.ws.readyState === WebSocket.OPEN) {
      player.ws.send(payload);
    }
  }
}

function toPlayerSnapshot(p: ServerPlayer): MpPlayerSnapshot {
  return {
    id: p.id,
    name: p.name,
    color: p.color,
    shipId: p.shipId,
    isHost: p.isHost,
    ready: p.ready,
    nextWaveReady: p.nextWaveReady,
    x: p.x,
    y: p.y,
    tilt: p.tilt,
    dashing: p.dashing,
    hp: p.hp,
    maxHp: p.maxHp,
    shield: p.shield,
    maxShield: p.maxShield,
    alive: p.alive,
    reviveProgress: p.reviveProgress,
    score: p.score,
    kills: p.kills,
    connected: p.ws.readyState === WebSocket.OPEN,
  };
}

function toEnemySnapshot(e: ServerEnemy): MpEnemySnapshot {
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

function toRoomSnapshot(room: ServerRoom): MpRoomSnapshot {
  return {
    code: room.code,
    phase: room.phase,
    wave: room.wave,
    waveKills: room.waveKills,
    waveTarget: room.waveTarget,
    teamScore: Math.floor(room.teamScore),
    hostId: room.hostId,
    bossTelegraph: room.bossTelegraph,
    players: Array.from(room.players.values()).map(toPlayerSnapshot),
    enemies: room.enemies.map(toEnemySnapshot),
    stations: room.stations.map((s) => ({
      id: s.id,
      x: Math.round(s.x),
      y: Math.round(s.y),
      targetY: s.targetY,
      r: s.r,
      stayTimer: Math.max(0, Math.round(s.stayTimer)),
      dockedPlayerIds: s.dockedPlayerIds,
    })),
  };
}

function getScaleFactor(room: ServerRoom): number {
  const count = Math.max(1, room.players.size);
  return 1 + (count - 1) * 0.55;
}

function assignSpawnPositions(room: ServerRoom): void {
  const players = Array.from(room.players.values());
  const spacing = Math.min(130, (ARENA_W - 220) / Math.max(1, players.length));
  const startX = ARENA_W / 2 - ((players.length - 1) * spacing) / 2;
  players.forEach((p, idx) => {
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

function startRoomGame(room: ServerRoom): void {
  room.phase = 'PLAYING';
  room.wave = 1;
  room.waveKills = 0;
  room.waveTarget = 10 + Math.max(0, room.players.size - 1) * 4;
  room.teamScore = 0;
  room.bossTelegraph = null;
  room.bossSpawnedThisWave = false;
  room.spawnTimer = 46;
  room.stationSpawnTimer = 440;
  room.enemies = [];
  room.stations = [];
  for (const p of room.players.values()) {
    p.score = 0;
    p.kills = 0;
    p.ready = false;
    p.nextWaveReady = false;
  }
  assignSpawnPositions(room);
  const mission = getMissionSpec(1);
  broadcast(room, { type: 'room:state', room: toRoomSnapshot(room) });
  broadcast(room, {
    type: 'room:banner',
    title: mission.missionTitle.toUpperCase(),
    subtitle: `${mission.sectorName} · ${room.players.size}P CO-OP`,
    color: '#38bdf8',
  });
}

function launchNextWave(room: ServerRoom): void {
  room.wave += 1;
  room.waveKills = 0;
  room.waveTarget = 10 + room.wave * 3 + Math.max(0, room.players.size - 1) * 4;
  room.bossSpawnedThisWave = false;
  room.bossTelegraph = null;
  room.spawnTimer = 36;
  room.stationSpawnTimer = 420;
  room.enemies = [];
  room.stations = [];
  room.phase = 'PLAYING';
  for (const p of room.players.values()) {
    p.nextWaveReady = false;
    if (!p.alive) {
      p.alive = true;
      p.hp = Math.max(2, Math.ceil(p.maxHp * 0.5));
      p.shield = Math.min(p.maxShield, 1);
      p.reviveProgress = 0;
    }
  }
  const mission = getMissionSpec(room.wave);
  broadcast(room, { type: 'room:state', room: toRoomSnapshot(room) });
  broadcast(room, {
    type: 'room:banner',
    title: mission.missionTitle.toUpperCase(),
    subtitle: `${mission.sectorName} · ${mission.factionName}`,
    color: mission.enemyAccentColor,
  });
}

function pickAlivePlayer(room: ServerRoom): ServerPlayer | null {
  const alive = Array.from(room.players.values()).filter((p) => p.alive);
  if (alive.length === 0) return null;
  return alive[Math.floor(Math.random() * alive.length)];
}

function spawnEnemyForRoom(room: ServerRoom): void {
  const mission = getMissionSpec(room.wave);
  const scale = getScaleFactor(room);
  const mix = mission.enemyMix;
  const roll = Math.random();
  let kind: ServerEnemy['kind'] = 'scout';
  let acc = mix.asteroid;
  if (roll < acc) kind = 'asteroid';
  else if (roll < (acc += mix.scout)) kind = 'scout';
  else if (roll < (acc += mix.interceptor)) kind = 'interceptor';
  else if (roll < (acc += mix.sniper)) kind = 'sniper';
  else kind = 'cruiser';

  if (kind === 'asteroid') {
    const r = Math.random() * 18 + 18;
    const hp = Math.max(2, Math.ceil((r / 9) * (1 + room.wave * 0.12) * Math.min(1.8, scale)));
    room.enemies.push({
      id: room.nextEnemyId++,
      kind: 'asteroid',
      x: Math.random() * (ARENA_W - r * 2 - 20) + r + 10,
      y: -r - 20,
      baseX: 0,
      targetY: 0,
      vx: (Math.random() - 0.5) * 1.4,
      vy: Math.random() * 1.6 + 1.4 + room.wave * 0.08,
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
      hullColor: room.wave === 3 ? '#164e63' : '#1e293b',
      accentColor: mission.enemyAccentColor,
    });
    return;
  }

  if (kind === 'scout') {
    const hp = (2.4 + room.wave * 0.5) * scale;
    room.enemies.push({
      id: room.nextEnemyId++,
      kind: 'scout',
      x: Math.random() * (ARENA_W - 80) + 40,
      y: -30,
      baseX: 0,
      targetY: 0,
      vx: (Math.random() - 0.5) * 0.8,
      vy: 2.35 + room.wave * 0.1,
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
      points: 60 + room.wave * 6,
      hullColor: mission.enemyHullColor,
      accentColor: mission.enemyAccentColor,
    });
  } else if (kind === 'interceptor') {
    const startX = Math.random() * (ARENA_W - 180) + 90;
    const hp = (2.7 + room.wave * 0.5) * scale;
    room.enemies.push({
      id: room.nextEnemyId++,
      kind: 'interceptor',
      x: startX,
      y: -30,
      baseX: startX,
      targetY: 0,
      vx: 0,
      vy: 2.2 + room.wave * 0.1,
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
      points: 80 + room.wave * 8,
      hullColor: mission.enemyHullColor,
      accentColor: mission.enemyAccentColor,
    });
  } else if (kind === 'sniper') {
    const hp = (4 + room.wave * 0.75) * scale;
    room.enemies.push({
      id: room.nextEnemyId++,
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
      points: 120 + room.wave * 10,
      hullColor: mission.enemyHullColor,
      accentColor: mission.enemyAccentColor,
    });
  } else {
    const hp = (9 + room.wave * 2.2) * scale;
    room.enemies.push({
      id: room.nextEnemyId++,
      kind: 'cruiser',
      x: Math.random() * (ARENA_W - 140) + 70,
      y: -48,
      baseX: 0,
      targetY: 0,
      vx: (Math.random() > 0.5 ? 1 : -1) * 0.95,
      vy: 1.0 + room.wave * 0.05,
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
      points: 190 + room.wave * 15,
      hullColor: mission.enemyHullColor,
      accentColor: mission.enemyAccentColor,
    });
  }
}

function spawnBossForRoom(room: ServerRoom): void {
  const mission = getMissionSpec(room.wave);
  const scale = getScaleFactor(room);
  const hp = Math.round((84 + room.wave * 48) * scale);
  room.bossTelegraph = null;
  room.enemies.push({
    id: room.nextEnemyId++,
    kind: 'boss',
    x: ARENA_W / 2,
    y: -95,
    baseX: ARENA_W / 2,
    targetY: 132,
    vx: 1.85 + room.wave * 0.08,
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
    points: 700 * room.wave,
    bossName: mission.bossName,
    bossId: mission.bossId,
    hullColor: mission.enemyHullColor,
    accentColor: mission.enemyAccentColor,
  });
  broadcast(room, {
    type: 'room:banner',
    title: mission.bossName,
    subtitle: `SPECIAL THREAT: ${mission.bossSpecialName.toUpperCase()}`,
    color: '#ef4444',
  });
}

function triggerBossSpecial(
  room: ServerRoom,
  boss: ServerEnemy,
  bulletsOut: MpEnemyBulletSpawn[],
  beamsOut: MpBeamSpawn[],
  hazardsOut: MpSpecialHazardSpawn[]
): void {
  const mission = getMissionSpec(room.wave);
  const target = pickAlivePlayer(room);
  const tx = target ? target.x : ARENA_W / 2;
  const ty = target ? target.y : ARENA_H - 120;
  room.bossTelegraph = null;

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
      const ang = room.globalTime * 0.1 + (k / 14) * Math.PI * 2;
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

function handleEnemyDestroyed(room: ServerRoom, idx: number, byPlayerId: string): void {
  const e = room.enemies[idx];
  if (!e) return;
  room.enemies.splice(idx, 1);

  const isBoss = e.kind === 'boss';
  const attacker = room.players.get(byPlayerId);
  if (attacker) {
    attacker.kills += 1;
    attacker.score += e.points;
  }
  room.teamScore += e.points;

  const color = e.kind === 'asteroid' ? '#f59e0b' : isBoss ? '#ef4444' : e.accentColor;
  broadcast(room, {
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
    room.bossTelegraph = null;
    room.phase = 'WAVE_SHOP';
    for (const p of room.players.values()) {
      p.nextWaveReady = false;
    }
    broadcast(room, { type: 'room:state', room: toRoomSnapshot(room) });
  } else {
    room.waveKills += 1;
  }
}

function stepRoom(room: ServerRoom): void {
  if (room.phase !== 'PLAYING' || room.players.size === 0) return;

  room.globalTime += TICK_DT;
  const mission = getMissionSpec(room.wave);
  const bulletsOut: MpEnemyBulletSpawn[] = [];
  const beamsOut: MpBeamSpawn[] = [];
  const hazardsOut: MpSpecialHazardSpawn[] = [];

  // Spawn enemies & boss
  const hasBoss = room.enemies.some((e) => e.kind === 'boss');
  if (!hasBoss) {
    if (room.waveKills >= room.waveTarget) {
      if (!room.bossSpawnedThisWave) {
        room.bossSpawnedThisWave = true;
        spawnBossForRoom(room);
      }
    } else {
      room.spawnTimer -= TICK_DT;
      if (room.spawnTimer <= 0) {
        spawnEnemyForRoom(room);
        const rateBoost = Math.min(12, (room.players.size - 1) * 4);
        room.spawnTimer = Math.max(14, 42 - room.wave * 2.8 - rateBoost);
      }
    }
  }

  // Update enemies
  for (let i = room.enemies.length - 1; i >= 0; i--) {
    const e = room.enemies[i];
    if (e.flash > 0) e.flash = Math.max(0, e.flash - TICK_DT);
    if (e.freezeTimer > 0) e.freezeTimer = Math.max(0, e.freezeTimer - TICK_DT);
    const moveFactor = e.freezeTimer > 0 ? 0.22 : 1;

    const target = pickAlivePlayer(room);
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
          e.fireTimer = Math.max(52, 108 - room.wave * 4);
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
            triggerBossSpecial(room, e, bulletsOut, beamsOut, hazardsOut);
            e.specialTimer = enraged ? 195 : 255;
          }
        } else {
          e.specialTimer -= TICK_DT;
          if (e.specialTimer <= 0) {
            e.specialTelegraph = 56;
            room.bossTelegraph = mission.bossSpecialTelegraph;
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
            const baseAng = room.globalTime * 0.12;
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
      room.enemies.splice(i, 1);
    }
  }

  // Spawn & update shared orbital charging stations
  if (room.stations.length === 0) {
    room.stationSpawnTimer -= TICK_DT;
    if (room.stationSpawnTimer <= 0) {
      room.stationSpawnTimer = 880;
      const sx = Math.random() * (ARENA_W - 220) + 110;
      room.stations.push({
        id: room.nextStationId++,
        x: sx,
        y: -70,
        targetY: ARENA_H * 0.44 + (Math.random() - 0.5) * 90,
        r: 76,
        stayTimer: 620,
        dockedPlayerIds: [],
      });
    }
  }

  for (let i = room.stations.length - 1; i >= 0; i--) {
    const st = room.stations[i];
    if (st.y < st.targetY && st.stayTimer > 0) {
      st.y += 1.9 * TICK_DT;
    } else if (st.stayTimer > 0) {
      st.stayTimer -= TICK_DT;
    } else {
      st.y += 1.6 * TICK_DT;
    }
    st.dockedPlayerIds = [];
    for (const p of room.players.values()) {
      if (p.alive && Math.hypot(p.x - st.x, p.y - st.y) < st.r + 16) {
        st.dockedPlayerIds.push(p.id);
      }
    }
    if (st.y > ARENA_H + 95) {
      room.stations.splice(i, 1);
    }
  }

  // Emit spawn events
  if (bulletsOut.length > 0) {
    broadcast(room, { type: 'room:enemy_bullets', bullets: bulletsOut });
  }
  if (beamsOut.length > 0) {
    broadcast(room, { type: 'room:boss_beams', beams: beamsOut });
  }
  if (hazardsOut.length > 0) {
    broadcast(room, { type: 'room:special_hazards', hazards: hazardsOut });
  }

  // Check game over (all connected players downed)
  if (room.players.size > 0 && Array.from(room.players.values()).every((p) => !p.alive)) {
    room.phase = 'GAME_OVER';
    room.bossTelegraph = null;
    broadcast(room, { type: 'room:state', room: toRoomSnapshot(room) });
    return;
  }

  broadcast(room, {
    type: 'room:tick',
    payload: {
      wave: room.wave,
      waveKills: room.waveKills,
      waveTarget: room.waveTarget,
      teamScore: Math.floor(room.teamScore),
      bossTelegraph: room.bossTelegraph,
      players: Array.from(room.players.values()).map(toPlayerSnapshot),
      enemies: room.enemies.map(toEnemySnapshot),
      stations: room.stations.map((s) => ({
        id: s.id,
        x: Math.round(s.x),
        y: Math.round(s.y),
        targetY: s.targetY,
        r: s.r,
        stayTimer: Math.max(0, Math.round(s.stayTimer)),
        dockedPlayerIds: s.dockedPlayerIds,
      })),
    },
  });
}

function removeSocketFromRoom(ws: WebSocket): void {
  const meta = socketMeta.get(ws);
  if (!meta) return;
  socketMeta.delete(ws);
  const room = rooms.get(meta.roomCode);
  if (!room) return;
  room.players.delete(meta.playerId);
  if (room.players.size === 0) {
    rooms.delete(meta.roomCode);
    return;
  }
  if (room.hostId === meta.playerId) {
    const nextHost = room.players.values().next().value;
    if (nextHost) {
      room.hostId = nextHost.id;
      nextHost.isHost = true;
    }
  }
  // If we were in WAVE_SHOP and remaining players are all ready, launch next wave
  if (room.phase === 'WAVE_SHOP') {
    const allReady = Array.from(room.players.values()).every((p) => p.nextWaveReady);
    if (allReady) {
      launchNextWave(room);
      return;
    }
  }
  broadcast(room, { type: 'room:state', room: toRoomSnapshot(room) });
}

function handleMessage(ws: WebSocket, raw: string): void {
  let msg: ClientToServerMessage;
  try {
    msg = JSON.parse(raw) as ClientToServerMessage;
  } catch {
    return;
  }
  if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;

  if (msg.type === 'ping') {
    send(ws, { type: 'pong', ts: Number(msg.ts) || Date.now() });
    return;
  }

  const existing = socketMeta.get(ws);
  if (existing) {
    const existingRoom = rooms.get(existing.roomCode);
    const existingPlayer = existingRoom?.players.get(existing.playerId);
    if (existingPlayer) {
      const now = Date.now();
      if (now >= existingPlayer.rateResetAt) {
        existingPlayer.rateCount = 0;
        existingPlayer.rateResetAt = now + 1000;
      }
      existingPlayer.rateCount += 1;
      if (existingPlayer.rateCount > 110) return;
      if (existingRoom) existingRoom.lastActivityAt = now;
    }
  }

  if (msg.type === 'room:create') {
    removeSocketFromRoom(ws);
    if (rooms.size >= MAX_ROOMS) {
      send(ws, { type: 'room:error', message: 'Server room capacity reached. Try again shortly.' });
      return;
    }
    const code = generateRoomCode();
    const playerId = crypto.randomUUID();
    const maxHp = Math.round(clampNum(msg.maxHp, 3, 20, 5));
    const maxShield = Math.round(clampNum(msg.maxShield, 0, 15, 2));
    const player: ServerPlayer = {
      id: playerId,
      name: sanitizeName(msg.name),
      color: MP_COLORS[0],
      shipId: sanitizeShipId(msg.shipId),
      isHost: true,
      ready: true,
      nextWaveReady: false,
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
      connected: true,
      ws,
      rateCount: 0,
      rateResetAt: Date.now() + 1000,
    };
    const room: ServerRoom = {
      code,
      phase: 'LOBBY',
      wave: 1,
      waveKills: 0,
      waveTarget: 10,
      teamScore: 0,
      hostId: playerId,
      bossTelegraph: null,
      bossSpawnedThisWave: false,
      spawnTimer: 40,
      stationSpawnTimer: 440,
      nextEnemyId: 1,
      nextStationId: 1,
      globalTime: 0,
      players: new Map([[playerId, player]]),
      enemies: [],
      stations: [],
      createdAt: Date.now(),
      lastActivityAt: Date.now(),
    };
    rooms.set(code, room);
    socketMeta.set(ws, { roomCode: code, playerId });
    send(ws, { type: 'room:welcome', playerId, room: toRoomSnapshot(room) });
    return;
  }

  if (msg.type === 'room:join') {
    removeSocketFromRoom(ws);
    const code = sanitizeCode(msg.code);
    const room = rooms.get(code);
    if (!room) {
      send(ws, { type: 'room:error', message: `Room "${code || '?'}" not found.` });
      return;
    }
    if (room.players.size >= MP_MAX_PLAYERS) {
      send(ws, { type: 'room:error', message: 'This squadron room is full (4/4 pilots).' });
      return;
    }
    if (room.phase !== 'LOBBY' && room.phase !== 'WAVE_SHOP') {
      send(ws, { type: 'room:error', message: 'Mission is already in progress. Try again between waves.' });
      return;
    }
    const usedColors = new Set(Array.from(room.players.values()).map((p) => p.color));
    const color = MP_COLORS.find((c) => !usedColors.has(c)) ?? MP_COLORS[room.players.size % MP_COLORS.length];
    const playerId = crypto.randomUUID();
    const maxHp = Math.round(clampNum(msg.maxHp, 3, 20, 5));
    const maxShield = Math.round(clampNum(msg.maxShield, 0, 15, 2));
    const player: ServerPlayer = {
      id: playerId,
      name: sanitizeName(msg.name),
      color,
      shipId: sanitizeShipId(msg.shipId),
      isHost: false,
      ready: false,
      nextWaveReady: false,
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
      connected: true,
      ws,
      rateCount: 0,
      rateResetAt: Date.now() + 1000,
    };
    room.players.set(playerId, player);
    socketMeta.set(ws, { roomCode: code, playerId });
    send(ws, { type: 'room:welcome', playerId, room: toRoomSnapshot(room) });
    broadcast(room, { type: 'room:state', room: toRoomSnapshot(room) }, playerId);
    return;
  }

  if (msg.type === 'room:leave') {
    removeSocketFromRoom(ws);
    return;
  }

  const meta = socketMeta.get(ws);
  if (!meta) return;
  const room = rooms.get(meta.roomCode);
  const player = room?.players.get(meta.playerId);
  if (!room || !player) return;

  if (msg.type === 'room:update_loadout') {
    if (msg.name !== undefined) player.name = sanitizeName(msg.name);
    player.shipId = sanitizeShipId(msg.shipId);
    player.maxHp = Math.round(clampNum(msg.maxHp, 3, 20, player.maxHp));
    player.maxShield = Math.round(clampNum(msg.maxShield, 0, 15, player.maxShield));
    if (room.phase === 'LOBBY') {
      player.hp = player.maxHp;
      player.shield = player.maxShield;
    }
    broadcast(room, { type: 'room:state', room: toRoomSnapshot(room) });
    return;
  }

  if (msg.type === 'room:toggle_ready') {
    player.ready = Boolean(msg.ready);
    broadcast(room, { type: 'room:state', room: toRoomSnapshot(room) });
    return;
  }

  if (msg.type === 'room:start') {
    if (room.hostId !== player.id || room.phase !== 'LOBBY') return;
    startRoomGame(room);
    return;
  }

  if (msg.type === 'room:next_wave_ready') {
    if (room.phase !== 'WAVE_SHOP') return;
    player.nextWaveReady = Boolean(msg.ready);
    const allReady = Array.from(room.players.values()).every((p) => p.nextWaveReady);
    if (allReady) {
      launchNextWave(room);
    } else {
      broadcast(room, { type: 'room:state', room: toRoomSnapshot(room) });
    }
    return;
  }

  if (msg.type === 'room:force_next_wave') {
    if (room.hostId !== player.id || room.phase !== 'WAVE_SHOP') return;
    launchNextWave(room);
    return;
  }

  if (msg.type === 'room:rematch') {
    if (room.hostId !== player.id) return;
    startRoomGame(room);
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

  if (msg.type === 'player:fire' && room.phase === 'PLAYING') {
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
    broadcast(room, { type: 'player:shots', playerId: player.id, shots }, player.id);
    return;
  }

  if (msg.type === 'player:special' && room.phase === 'PLAYING' && player.alive) {
    const validSpecials = new Set([
      'emp_shockwave',
      'rail_salvo',
      'cryo_stasis',
      'orbital_beam',
      'cluster_barrage',
      'singularity_overdrive',
    ]);
    const specialId = validSpecials.has(msg.specialId) ? msg.specialId : 'emp_shockwave';
    const x = clampNum(msg.x, 0, ARENA_W, player.x);
    const y = clampNum(msg.y, 0, ARENA_H, player.y);
    broadcast(room, {
      type: 'room:special_fx',
      playerId: player.id,
      specialId,
      name: typeof msg.name === 'string' ? msg.name.slice(0, 32) : 'EMP Shockwave',
      color: typeof msg.color === 'string' && msg.color.length <= 16 ? msg.color : '#38bdf8',
      x,
      y,
    });
    const dmgBase = specialId === 'cryo_stasis' ? 14 : specialId === 'singularity_overdrive' ? 28 : 18;
    const bossPct = specialId === 'singularity_overdrive' ? 0.2 : 0.14;
    for (let i = room.enemies.length - 1; i >= 0; i--) {
      const e = room.enemies[i];
      if (specialId === 'cryo_stasis') e.freezeTimer = 210;
      const dmg = e.kind === 'boss' ? Math.max(18, e.maxHp * bossPct) : dmgBase;
      e.hp -= dmg;
      e.flash = 8;
      if (e.hp <= 0) {
        handleEnemyDestroyed(room, i, player.id);
      }
    }
    return;
  }

  if (msg.type === 'player:revive_pulse' && room.phase === 'PLAYING' && player.alive) {
    const target = room.players.get(msg.targetId);
    if (!target || target.alive) return;
    if (Math.hypot(target.x - player.x, target.y - player.y) > 105) return;
    const delta = clampNum(msg.delta, 0, 0.2, 0.04);
    target.reviveProgress = Math.min(1, target.reviveProgress + delta);
    if (target.reviveProgress >= 1) {
      target.reviveProgress = 0;
      target.alive = true;
      target.hp = Math.max(2, Math.ceil(target.maxHp * 0.45));
      target.shield = Math.min(target.maxShield, 1);
      broadcast(room, {
        type: 'room:revived',
        targetId: target.id,
        byId: player.id,
        x: target.x,
        y: target.y,
      });
    }
    return;
  }

  if (msg.type === 'enemy:hit' && room.phase === 'PLAYING') {
    const enemyId = Number(msg.enemyId);
    const dmg = clampNum(msg.damage, 0.1, 35, 1);
    const idx = room.enemies.findIndex((e) => e.id === enemyId);
    if (idx === -1) return;
    const enemy = room.enemies[idx];
    enemy.hp -= dmg;
    enemy.flash = 4;
    if (enemy.hp <= 0) {
      handleEnemyDestroyed(room, idx, player.id);
    }
  }
}

async function startServer(): Promise<void> {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const isProd = process.env.NODE_ENV === 'production';
  const PORT = Number(process.env.PORT) || 3000;

  const allowedOriginsRaw = process.env.ALLOWED_ORIGINS?.trim() ?? '';
  const allowedOrigins = new Set(
    allowedOriginsRaw
      ? allowedOriginsRaw
          .split(',')
          .map((o) => o.trim().replace(/\/+$/, ''))
          .filter(Boolean)
      : []
  );

  const app = express();
  app.disable('x-powered-by');
  app.get('/api/health', (req, res) => {
    const reqOrigin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
    if (allowedOrigins.size === 0) {
      res.setHeader('Access-Control-Allow-Origin', '*');
    } else if (reqOrigin && allowedOrigins.has(reqOrigin.replace(/\/+$/, ''))) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, activeRooms: rooms.size });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 16384,
    verifyClient:
      allowedOrigins.size > 0
        ? (info, cb) => {
            const origin = (info.origin || '').replace(/\/+$/, '');
            cb(Boolean(origin && allowedOrigins.has(origin)), 403, 'Origin not allowed');
          }
        : undefined,
  });

  wss.on('connection', (ws) => {
    ws.on('message', (data) => {
      handleMessage(ws, data.toString());
    });
    ws.on('close', () => {
      removeSocketFromRoom(ws);
    });
    ws.on('error', () => {
      removeSocketFromRoom(ws);
    });
  });

  // Authoritative 20Hz simulation loop
  const simInterval = setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms.entries()) {
      if (room.players.size === 0 || now - room.lastActivityAt > 1000 * 60 * 45) {
        rooms.delete(code);
        continue;
      }
      if (room.phase === 'PLAYING') {
        stepRoom(room);
      }
    }
  }, TICK_MS);
  simInterval.unref();

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Galaxy Overdrive server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server startup error:', err);
  process.exit(1);
});
