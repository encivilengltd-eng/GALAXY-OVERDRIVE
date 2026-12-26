import { useState } from 'react';
import { Flame, Shield, Zap } from 'lucide-react';
import type { MpRoomSnapshot } from '../game/multiplayerTypes';
import { SHIP_SPECS } from '../game/ships';
import { HudSnapshot, PermanentUpgrades, ShipId } from '../game/types';

const BOSS_ART_SRC = '/src/assets/images/boss_dreadnought_art_1797026412396.jpg';

interface TacticalSidebarProps {
  hud: HudSnapshot;
  shipId: ShipId;
  upgrades: PermanentUpgrades;
  autoFire: boolean;
  isPlaying: boolean;
  mpRoom?: MpRoomSnapshot | null;
  mpLocalPlayerId?: string | null;
  onToggleAutoFire: () => void;
  onTriggerDash: () => void;
  onTriggerNova: () => void;
}

export function TacticalSidebar({
  hud,
  shipId,
  upgrades,
  autoFire,
  isPlaying,
  mpRoom,
  mpLocalPlayerId,
  onToggleAutoFire,
  onTriggerDash,
  onTriggerNova,
}: TacticalSidebarProps) {
  const [bossImgFailed, setBossImgFailed] = useState(false);
  const spec = SHIP_SPECS[shipId];
  const hullState = hud.hp <= 1 ? 'Critical' : hud.hp <= Math.ceil(hud.maxHp * 0.4) ? 'Damaged' : 'Stable';
  const wavePct = Math.min(100, Math.round((hud.waveKills / Math.max(1, hud.waveTarget)) * 100));
  const novaReady = hud.novaCharge >= 100;
  const dashReady = hud.dashReadyRatio >= 0.99;

  return (
    <aside className="hidden lg:flex flex-col w-80 shrink-0 bg-[#0B101D] border-l border-slate-800/80 p-5 gap-5 overflow-y-auto">
      {/* Ship & Mission Header */}
      <div className="pb-4 border-b border-slate-800/80">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-100 truncate">{spec.name}</h2>
          <span className="text-xs font-mono tabular-nums text-amber-400 shrink-0">
            Level {hud.wave}
          </span>
        </div>

        <div className="mt-1.5 text-xs">
          <div className="font-medium text-sky-300 truncate">{hud.missionTitle}</div>
          <div className="text-[11px] text-slate-400 truncate">
            {hud.sectorName} · {hud.factionName}
          </div>
        </div>

        {/* Boss Threat Panel OR Wave Progress */}
        {hud.boss ? (
          <div className="mt-3 rounded-lg overflow-hidden border border-rose-500/50 bg-[#140C14]">
            <div className="relative h-24 w-full bg-slate-950">
              {!bossImgFailed ? (
                <img
                  src={BOSS_ART_SRC}
                  alt="Enemy Dreadnought capital warship"
                  referrerPolicy="no-referrer"
                  onError={() => setBossImgFailed(true)}
                  className="w-full h-full object-cover opacity-75"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-r from-rose-950 to-slate-950" />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#140C14] via-[#140C14]/40 to-transparent" />
              <div className="absolute bottom-2 left-3 right-3 flex items-baseline justify-between">
                <span className="text-xs font-bold text-rose-300 truncate">{hud.boss.name}</span>
                <span className="text-[11px] font-mono text-amber-300 shrink-0">
                  Phase {hud.boss.phase}
                </span>
              </div>
            </div>
            <div className="p-3 space-y-2">
              <div>
                <div className="flex justify-between text-[11px] font-mono tabular-nums text-rose-200 mb-1.5">
                  <span>Boss Integrity</span>
                  <span>
                    {hud.boss.hp} / {hud.boss.maxHp}
                  </span>
                </div>
                <div className="h-2.5 w-full bg-slate-900 rounded-xs overflow-hidden">
                  <div
                    className="h-full bg-rose-500 transition-all duration-100"
                    style={{ width: `${Math.max(0, (hud.boss.hp / Math.max(1, hud.boss.maxHp)) * 100)}%` }}
                  />
                </div>
              </div>
              <div className="text-[11px] leading-snug text-rose-300/90">
                <span className="text-slate-400">Special Threat: </span>
                <span className="font-semibold text-amber-300">
                  {hud.bossTelegraph ? hud.bossTelegraph : hud.bossSpecialName}
                </span>
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-3">
            <div className="flex justify-between text-xs text-slate-400 mb-1.5 font-mono tabular-nums">
              <span>Patrol Clearance</span>
              <span>
                {hud.waveKills}/{hud.waveTarget}
              </span>
            </div>
            <div className="h-2 w-full bg-slate-800/90 rounded-xs overflow-hidden">
              <div
                className="h-full bg-sky-400 transition-all duration-150"
                style={{ width: `${wavePct}%` }}
              />
            </div>
            <p className="text-[11px] text-slate-400 mt-1.5">
              Commander arrives after patrol clearance.
            </p>
          </div>
        )}
      </div>

      {/* Live Co-Op Squadron Roster */}
      {mpRoom && (
        <div className="space-y-2.5 pb-4 border-b border-slate-800/80">
          <div className="flex items-baseline justify-between">
            <span className="text-xs font-semibold text-slate-300">
              Squadron · {mpRoom.code}
            </span>
            <span className="text-[11px] font-mono tabular-nums text-amber-400">
              Team {mpRoom.teamScore.toLocaleString()}
            </span>
          </div>
          <div className="space-y-1.5">
            {mpRoom.players.map((pl) => {
              const isMe = pl.id === mpLocalPlayerId;
              return (
                <div
                  key={pl.id}
                  className="px-2.5 py-2 rounded-lg bg-[#10182A] border border-slate-800/90 text-[11px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold truncate" style={{ color: pl.color }}>
                      {pl.name} {isMe ? '(You)' : ''}
                    </span>
                    <span
                      className={`font-mono shrink-0 ${
                        !pl.alive ? 'text-rose-400 font-semibold' : 'text-emerald-400'
                      }`}
                    >
                      {!pl.alive
                        ? `Down ${Math.round(pl.reviveProgress * 100)}%`
                        : `HP ${pl.hp}/${pl.maxHp}`}
                    </span>
                  </div>
                  <div className="flex items-center justify-between font-mono tabular-nums text-slate-400 mt-0.5">
                    <span>SH {pl.shield}/{pl.maxShield}</span>
                    <span>{pl.kills} kills · {pl.score.toLocaleString()}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Hull, Shield & Reactor Energy Gauges */}
      <div className="space-y-3.5 pb-4 border-b border-slate-800/80">
        <div>
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="font-medium text-slate-200">Hull Integrity</span>
            <span
              className={`font-mono tabular-nums ${
                hud.hp <= 1 ? 'text-rose-400' : 'text-emerald-400'
              }`}
            >
              {hud.hp}/{hud.maxHp} · {hullState}
            </span>
          </div>
          <div className="flex gap-1">
            {Array.from({ length: hud.maxHp }).map((_, i) => (
              <div
                key={i}
                className={`h-2.5 flex-1 rounded-xs transition-colors ${
                  i < hud.hp
                    ? hud.hp <= 1
                      ? 'bg-rose-500'
                      : 'bg-emerald-400'
                    : 'bg-slate-800'
                }`}
              />
            ))}
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="font-medium text-slate-200">Shield Pips</span>
            <span className="font-mono tabular-nums text-sky-400">
              {hud.shield}/{hud.maxShield} · {hud.shield > 0 ? 'Active' : 'Depleted'}
            </span>
          </div>
          <div className="flex gap-1">
            {Array.from({ length: hud.maxShield }).map((_, i) => (
              <div
                key={i}
                className={`h-2.5 flex-1 rounded-xs transition-colors ${
                  i < hud.shield ? 'bg-sky-400' : 'bg-slate-800'
                }`}
              />
            ))}
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="font-medium text-slate-200">Reactor Energy</span>
            <span
              className={`font-mono tabular-nums ${
                hud.isChargingInArena
                  ? 'text-cyan-300 font-semibold'
                  : hud.energy >= 35
                    ? 'text-amber-300'
                    : 'text-slate-400'
              }`}
            >
              {hud.energy}% · {hud.isChargingInArena ? 'Charging' : hud.energy >= 35 ? 'Supercharged' : 'Low'}
            </span>
          </div>
          <div className="h-2 w-full bg-slate-800 rounded-xs overflow-hidden">
            <div
              className={`h-full transition-all duration-100 ${
                hud.isChargingInArena ? 'bg-cyan-400' : hud.energy >= 35 ? 'bg-amber-400' : 'bg-slate-500'
              }`}
              style={{ width: `${hud.energy}%` }}
            />
          </div>
        </div>
      </div>

      {/* Tactical Systems (Interactive Controls) */}
      <div className="space-y-2.5 pb-4 border-b border-slate-800/80">
        <div className="text-xs font-semibold text-slate-300">Ship Systems</div>

        <button
          type="button"
          disabled={!isPlaying || !dashReady}
          onClick={onTriggerDash}
          className={`w-full p-3 rounded-lg border text-left transition-colors ${
            isPlaying && dashReady
              ? 'bg-[#121D33] border-sky-500/60 hover:bg-[#172642]'
              : 'bg-[#0F1626] border-slate-800/80 opacity-75 cursor-not-allowed'
          }`}
        >
          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-100">
              <Zap className="w-3.5 h-3.5 text-sky-400" />
              Hyper-Dash
            </span>
            <span className="font-mono text-[11px] text-slate-400">
              {dashReady ? 'Ready · Shift' : `${Math.round(hud.dashReadyRatio * 100)}%`}
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full bg-slate-800 rounded-xs overflow-hidden">
            <div
              className="h-full bg-sky-400"
              style={{ width: `${Math.round(hud.dashReadyRatio * 100)}%` }}
            />
          </div>
        </button>

        <button
          type="button"
          disabled={!isPlaying || !novaReady}
          onClick={onTriggerNova}
          className={`w-full p-3 rounded-lg border text-left transition-colors ${
            isPlaying && novaReady
              ? 'bg-amber-500/15 border-amber-400 hover:bg-amber-500/25'
              : 'bg-[#0F1626] border-slate-800/80 opacity-75 cursor-not-allowed'
          }`}
        >
          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-100 truncate">
              <Flame className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="truncate">{hud.playerSpecialName}</span>
            </span>
            <span className="font-mono text-[11px] tabular-nums text-amber-300 shrink-0">
              {novaReady ? 'Ready · E' : `${hud.novaCharge}%`}
            </span>
          </div>
          <p className="text-[11px] text-slate-400 mt-1 leading-snug">{hud.playerSpecialDesc}</p>
          <div className="mt-2 h-1.5 w-full bg-slate-800 rounded-xs overflow-hidden">
            <div
              className={`h-full ${novaReady ? 'bg-amber-400' : 'bg-amber-500/70'}`}
              style={{ width: `${hud.novaCharge}%` }}
            />
          </div>
        </button>
      </div>

      {/* Active Weapon Boosts & Installed Upgrades */}
      <div className="space-y-3 pb-4 border-b border-slate-800/80">
        <div className="text-xs font-semibold text-slate-300">Installed Upgrades</div>
        <div className="grid grid-cols-2 gap-y-1.5 gap-x-3 text-xs font-mono tabular-nums text-slate-400">
          <div>
            Damage <span className="text-slate-100">Lv {upgrades.weapon}</span>
          </div>
          <div>
            Speed <span className="text-slate-100">Lv {upgrades.speed}</span>
          </div>
          <div>
            Health <span className="text-slate-100">Lv {upgrades.hull}</span>
          </div>
          <div>
            Shields <span className="text-slate-100">Lv {upgrades.shield}</span>
          </div>
          <div>
            Dash <span className="text-slate-100">Lv {upgrades.dash}</span>
          </div>
          <div>
            Drones <span className="text-emerald-400">{hud.droneCount}</span>
          </div>
        </div>

        {(hud.tripleSeconds > 0 || hud.rapidSeconds > 0 || hud.homingLevel > 0) && (
          <div className="pt-2 space-y-1 text-xs font-mono tabular-nums">
            {hud.tripleSeconds > 0 && (
              <div className="flex justify-between text-amber-400">
                <span>Triple Volley</span>
                <span>{hud.tripleSeconds.toFixed(1)}s</span>
              </div>
            )}
            {hud.rapidSeconds > 0 && (
              <div className="flex justify-between text-sky-400">
                <span>Overdrive Fire</span>
                <span>{hud.rapidSeconds.toFixed(1)}s</span>
              </div>
            )}
            {hud.homingLevel > 0 && (
              <div className="flex justify-between text-emerald-400">
                <span>Homing Missiles</span>
                <span>Lv {hud.homingLevel}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Auto-fire Toggle & Keybinds */}
      <div className="mt-auto space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs text-slate-300">Auto-Fire Cannons</span>
          <button
            type="button"
            onClick={onToggleAutoFire}
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              autoFire
                ? 'bg-amber-500 text-slate-950'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            {autoFire ? 'On' : 'Off'}
          </button>
        </div>

        <div className="text-[11px] text-slate-400 leading-relaxed flex flex-wrap gap-x-2 gap-y-1">
          <span>WASD / Arrows: Fly</span>
          <span aria-hidden="true">·</span>
          <span>Space: Fire</span>
          <span aria-hidden="true">·</span>
          <span>Shift: Dash</span>
          <span aria-hidden="true">·</span>
          <span>E: Nova</span>
          <span aria-hidden="true">·</span>
          <span>P: Pause</span>
        </div>

        <div className="flex items-center gap-2 text-[11px] text-slate-500">
          <Shield className="w-3.5 h-3.5 text-slate-600 shrink-0" />
          <span>Spend accumulated score between every wave.</span>
        </div>
      </div>
    </aside>
  );
}
