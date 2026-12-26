import { useEffect, useState } from 'react';
import { ArrowRight, BatteryCharging, Crosshair, Gauge, Heart, Shield, Sparkles, Wrench, Zap } from 'lucide-react';
import { soundEngine } from '../game/audio';
import { getMissionSpec } from '../game/missions';
import type { MpRoomSnapshot } from '../game/multiplayerTypes';
import { PERMANENT_UPGRADES, SHIP_SPECS, TACTICAL_MODULES } from '../game/ships';
import { getUpgradeCost } from '../game/storage';
import { HudSnapshot, PermanentUpgrades, ShipId, TacticalModuleId, UpgradeKey } from '../game/types';
import { ShipPreviewSvg } from './ShipPreviewSvg';

const STATION_ART_SRC = '/src/assets/images/orbital_recharge_station_1797108674241.jpg';

interface WaveShopModalProps {
  waveCompleted: number;
  hud: HudSnapshot;
  shipId: ShipId;
  upgrades: PermanentUpgrades;
  mpRoom?: MpRoomSnapshot | null;
  mpLocalPlayerId?: string | null;
  onRefillStation: (target: 'reactor' | 'shield' | 'hull' | 'all') => void;
  onBuyPermanent: (key: UpgradeKey, cost: number) => void;
  onBuyTactical: (moduleId: TacticalModuleId, cost: number) => void;
  onContinue: () => void;
  onForceNextWave?: () => void;
}

const UPGRADE_ICONS: Record<UpgradeKey, typeof Crosshair> = {
  weapon: Crosshair,
  speed: Gauge,
  hull: Heart,
  shield: Shield,
  dash: Zap,
};

export function WaveShopModal({
  waveCompleted,
  hud,
  shipId,
  upgrades,
  mpRoom,
  mpLocalPlayerId,
  onRefillStation,
  onBuyPermanent,
  onBuyTactical,
  onContinue,
  onForceNextWave,
}: WaveShopModalProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [isChargingAnim, setIsChargingAnim] = useState(false);
  const nextWave = waveCompleted + 1;
  const nextMission = getMissionSpec(nextWave);
  const activeShip = SHIP_SPECS[shipId];
  const isCoOp = Boolean(mpRoom);
  const mpLocalPlayer = mpRoom?.players.find((p) => p.id === mpLocalPlayerId) ?? null;
  const mpReadyCount = mpRoom ? mpRoom.players.filter((p) => p.nextWaveReady).length : 0;
  const mpIsHost = Boolean(mpRoom && mpLocalPlayerId && mpRoom.hostId === mpLocalPlayerId);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Enter') {
        e.preventDefault();
        onContinue();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onContinue]);

  const handleDockChargeReactor = () => {
    soundEngine.unlock();
    setIsChargingAnim(true);
    soundEngine.chargeTick(140);
    setTimeout(() => {
      onRefillStation('reactor');
      setIsChargingAnim(false);
    }, 360);
  };

  const reactorFull = hud.energy >= 100 && hud.novaCharge >= 60;

  return (
    <div
      className="absolute inset-0 z-30 flex items-center justify-center bg-[#050811]/90 backdrop-blur-sm p-4 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Orbital Recharge Dock and Upgrade Station"
    >
      <div className="w-full max-w-4xl bg-[#0D1321] border border-slate-800 rounded-xl shadow-2xl overflow-hidden my-auto">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-6 py-4 border-b border-slate-800/90 bg-[#0A101D]">
          <div>
            <p className="text-xs font-medium text-cyan-400">
              Docked at Orbital Recharge Station · Level {waveCompleted} Cleared · Next Commander: {nextMission.bossName}
            </p>
            <h2
              className="text-3xl font-bold tracking-tight text-slate-50 mt-0.5"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Recharge Bay & Upgrade Shop
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <div className="text-left sm:text-right">
              <div className="text-xs text-slate-400">Available Score</div>
              <div className="text-2xl font-bold text-amber-400 font-mono tabular-nums">
                {hud.score.toLocaleString()}
              </div>
            </div>
            {isCoOp && mpRoom ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onContinue}
                  className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-lg font-semibold text-sm transition-colors whitespace-nowrap shrink-0 ${
                    mpLocalPlayer?.nextWaveReady
                      ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                      : 'bg-sky-500 hover:bg-sky-400 text-slate-950'
                  }`}
                >
                  <span>
                    {mpLocalPlayer?.nextWaveReady
                      ? `Ready (${mpReadyCount}/${mpRoom.players.length})`
                      : `Ready · ${mpReadyCount}/${mpRoom.players.length}`}
                  </span>
                </button>
                {mpIsHost && onForceNextWave && (
                  <button
                    type="button"
                    onClick={onForceNextWave}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>Launch</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={onContinue}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
              >
                <span>Launch Wave {nextWave}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        <div className="p-6 space-y-6 max-h-[78vh] overflow-y-auto">
          {/* Next Level Mission Intelligence Briefing */}
          <section className="p-4 rounded-xl border border-slate-800 bg-[#0A101D] space-y-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <div className="text-[11px] font-mono text-amber-400">{nextMission.missionCode}</div>
                <h3 className="text-base font-bold text-slate-100">
                  Next Sortie: {nextMission.missionTitle} — {nextMission.sectorName}
                </h3>
              </div>
              <span className="text-xs font-mono text-rose-400">
                Hostile Commander: {nextMission.bossName}
              </span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">{nextMission.briefing}</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-xs">
              <div className="p-2.5 rounded-lg bg-[#0E1627] border border-slate-800/80">
                <div className="text-[11px] text-slate-400">Enemy Faction</div>
                <div className="font-semibold text-slate-100 mt-0.5">{nextMission.factionName}</div>
              </div>
              <div className="p-2.5 rounded-lg bg-[#0E1627] border border-slate-800/80">
                <div className="text-[11px] text-slate-400">Incoming Boss Special</div>
                <div className="font-semibold text-rose-300 mt-0.5">{nextMission.bossSpecialName}</div>
              </div>
              <div className="p-2.5 rounded-lg bg-[#0E1627] border border-slate-800/80">
                <div className="text-[11px] text-slate-400">Your Unlocked Special (E)</div>
                <div className="font-semibold text-cyan-300 mt-0.5">{nextMission.playerSpecialName}</div>
              </div>
            </div>
          </section>

          {/* Interactive Orbital Docking & Refill Pad */}
          <section className="relative rounded-xl overflow-hidden border border-cyan-500/35 bg-[#09101E]">
            <div className="grid grid-cols-1 md:grid-cols-12 items-stretch">
              {/* Station Visual Bay with Docked Ship */}
              <div className="md:col-span-5 relative min-h-[190px] flex items-center justify-center overflow-hidden bg-slate-950">
                {!imgFailed ? (
                  <img
                    src={STATION_ART_SRC}
                    alt="Orbital starfighter charging dock with glowing cyan and amber conduits"
                    referrerPolicy="no-referrer"
                    onError={() => setImgFailed(true)}
                    className="absolute inset-0 w-full h-full object-cover opacity-55"
                  />
                ) : (
                  <div className="absolute inset-0 bg-gradient-to-br from-cyan-950/50 to-slate-950" />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#09101E] via-[#09101E]/35 to-transparent" />

                {/* Charging Conduit Rings & Ship */}
                <div className="relative z-10 flex flex-col items-center justify-center p-4">
                  <div
                    className={`relative rounded-full p-4 border-2 transition-all duration-300 ${
                      isChargingAnim
                        ? 'border-cyan-300 bg-cyan-500/25 scale-105 shadow-[0_0_32px_rgba(34,211,238,0.45)]'
                        : 'border-cyan-400/50 bg-[#070D1A]/75'
                    }`}
                  >
                    <ShipPreviewSvg shipId={shipId} className="w-16 h-16" />
                  </div>
                  <div className="mt-2.5 text-center">
                    <div className="text-xs font-semibold text-slate-100">{activeShip.name}</div>
                    <div className="text-[11px] font-mono text-cyan-300">
                      {isChargingAnim ? 'CHARGING CONDUITS ACTIVE' : 'DOCKED ON PAD 01'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Live Recharge Meters & Station Refill Controls */}
              <div className="md:col-span-7 p-5 flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-100">Ship Power & Vitals</span>
                    <span className="text-xs text-slate-400">Free reactor recharge every wave</span>
                  </div>

                  {/* Reactor Energy Meter */}
                  <div>
                    <div className="flex justify-between text-xs mb-1 font-mono tabular-nums">
                      <span className="text-cyan-300">Reactor Energy (Supercharge)</span>
                      <span className="text-slate-200">{hud.energy}%</span>
                    </div>
                    <div className="h-2.5 w-full bg-slate-800 rounded-xs overflow-hidden">
                      <div
                        className="h-full bg-cyan-400 transition-all duration-300"
                        style={{ width: `${hud.energy}%` }}
                      />
                    </div>
                  </div>

                  {/* Hull & Shield Status */}
                  <div className="grid grid-cols-2 gap-4 pt-1 font-mono tabular-nums text-xs">
                    <div>
                      <div className="flex justify-between text-slate-300 mb-1">
                        <span>Hull</span>
                        <span className="text-emerald-400">
                          {hud.hp}/{hud.maxHp}
                        </span>
                      </div>
                      <div className="flex gap-1">
                        {Array.from({ length: hud.maxHp }).map((_, idx) => (
                          <div
                            key={idx}
                            className={`h-2 flex-1 rounded-xs ${
                              idx < hud.hp ? 'bg-emerald-400' : 'bg-slate-800'
                            }`}
                          />
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="flex justify-between text-slate-300 mb-1">
                        <span>Shields</span>
                        <span className="text-sky-400">
                          {hud.shield}/{hud.maxShield}
                        </span>
                      </div>
                      <div className="flex gap-1">
                        {Array.from({ length: hud.maxShield }).map((_, idx) => (
                          <div
                            key={idx}
                            className={`h-2 flex-1 rounded-xs ${
                              idx < hud.shield ? 'bg-sky-400' : 'bg-slate-800'
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Refill Action Strip */}
                <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-800/80">
                  <button
                    type="button"
                    disabled={reactorFull || isChargingAnim}
                    onClick={handleDockChargeReactor}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                      reactorFull
                        ? 'bg-slate-800/80 text-cyan-400 cursor-default'
                        : 'bg-cyan-500 hover:bg-cyan-400 text-slate-950'
                    }`}
                  >
                    <BatteryCharging className="w-4 h-4" />
                    <span>{reactorFull ? 'Reactor & Nova Charged' : 'Charge Reactor · Free'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={hud.shield >= hud.maxShield || hud.score < 300}
                    onClick={() => onBuyTactical('shield_refill', 300)}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-semibold font-mono tabular-nums transition-colors whitespace-nowrap ${
                      hud.shield >= hud.maxShield
                        ? 'bg-slate-800/80 text-sky-400 cursor-default'
                        : hud.score >= 300
                          ? 'bg-sky-500 hover:bg-sky-400 text-slate-950'
                          : 'bg-slate-800/70 text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    <Shield className="w-3.5 h-3.5" />
                    <span>{hud.shield >= hud.maxShield ? 'Shields Full' : 'Refill Shields · 300'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={hud.hp >= hud.maxHp || hud.score < 350}
                    onClick={() => onBuyTactical('hull_repair', 350)}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-semibold font-mono tabular-nums transition-colors whitespace-nowrap ${
                      hud.hp >= hud.maxHp
                        ? 'bg-slate-800/80 text-emerald-400 cursor-default'
                        : hud.score >= 350
                          ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                          : 'bg-slate-800/70 text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    <Wrench className="w-3.5 h-3.5" />
                    <span>{hud.hp >= hud.maxHp ? 'Hull Full' : 'Repair +2 Hull · 350'}</span>
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Permanent Ship Upgrades */}
          <section>
            <div className="flex items-baseline justify-between gap-4 mb-3">
              <h3 className="text-sm font-semibold text-slate-100">Permanent Ship Upgrades</h3>
              <span className="text-xs text-slate-400">Saved permanently across all runs</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {PERMANENT_UPGRADES.map((def) => {
                const level = upgrades[def.key];
                const isMaxed = level >= def.maxLevel;
                const cost = getUpgradeCost(def.baseCost, def.costStep, level);
                const canAfford = !isMaxed && hud.score >= cost;
                const Icon = UPGRADE_ICONS[def.key];

                return (
                  <div
                    key={def.key}
                    className="flex flex-col justify-between gap-3 p-4 rounded-lg bg-[#121A2C] border border-slate-800/90"
                  >
                    <div className="flex items-start gap-3">
                      <div className="w-9 h-9 rounded-lg bg-slate-900 border border-slate-700/80 flex items-center justify-center shrink-0 text-amber-400">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-slate-100">{def.name}</span>
                          <span className="text-xs font-mono tabular-nums text-slate-400">
                            Lv {level}/{def.maxLevel}
                          </span>
                        </div>
                        <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">{def.effectPerLevel}</p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-1">
                      <div className="flex items-center gap-1.5 flex-1">
                        {Array.from({ length: def.maxLevel }).map((_, idx) => (
                          <div
                            key={idx}
                            className={`h-2 flex-1 rounded-xs transition-colors ${
                              idx < level ? 'bg-amber-400' : 'bg-slate-800'
                            }`}
                          />
                        ))}
                      </div>

                      <button
                        type="button"
                        disabled={!canAfford}
                        onClick={() => onBuyPermanent(def.key, cost)}
                        className={`px-3.5 py-1.5 rounded-md text-xs font-semibold font-mono tabular-nums transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 ${
                          isMaxed
                            ? 'bg-slate-800/80 text-emerald-400 cursor-default'
                            : canAfford
                              ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                              : 'bg-slate-800/70 text-slate-500 cursor-not-allowed'
                        }`}
                      >
                        {isMaxed ? 'Maxed' : `Buy · ${cost.toLocaleString()}`}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Tactical Ordnance Support */}
          <section className="pt-4 border-t border-slate-800/80">
            <div className="flex items-baseline justify-between gap-4 mb-3">
              <h3 className="text-sm font-semibold text-slate-100">Mission Support Pods</h3>
              <span className="text-xs text-slate-400">Active for the remainder of this run</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {TACTICAL_MODULES.filter((m) => m.id === 'wingman_drone' || m.id === 'homing_missiles').map(
                (mod) => {
                  const statusText =
                    mod.id === 'wingman_drone'
                      ? `${hud.droneCount}/2 Active`
                      : `Lv ${hud.homingLevel}/3`;
                  const unavailable =
                    mod.id === 'wingman_drone' ? hud.droneCount >= 2 : hud.homingLevel >= 3;
                  const canAfford = !unavailable && hud.score >= mod.cost;

                  return (
                    <div
                      key={mod.id}
                      className="flex items-center justify-between gap-3 px-4 py-3 rounded-lg bg-[#121A2C] border border-slate-800/90"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                          <span className="text-xs font-semibold text-slate-100 truncate">{mod.name}</span>
                          <span className="text-[11px] font-mono text-slate-400 shrink-0">
                            {statusText}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">{mod.description}</p>
                      </div>

                      <button
                        type="button"
                        disabled={!canAfford}
                        onClick={() => onBuyTactical(mod.id, mod.cost)}
                        className={`px-3 py-1.5 rounded-md text-xs font-semibold font-mono tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                          unavailable
                            ? 'bg-slate-800/80 text-slate-400 cursor-default'
                            : canAfford
                              ? 'bg-sky-500 hover:bg-sky-400 text-slate-950'
                              : 'bg-slate-800/70 text-slate-500 cursor-not-allowed'
                        }`}
                      >
                        {unavailable ? 'Maxed' : `${mod.cost.toLocaleString()}`}
                      </button>
                    </div>
                  );
                }
              )}
            </div>
          </section>
        </div>

        <div className="flex items-center justify-between px-6 py-3.5 border-t border-slate-800/90 bg-[#0A101D] text-xs text-slate-400">
          <span>
            Unspent score carries into Wave {nextWave}. Fly into blue Dock Pads in space to recharge mid-wave.
          </span>
          <span className="hidden sm:inline font-mono text-slate-500">Enter to launch</span>
        </div>
      </div>
    </div>
  );
}
