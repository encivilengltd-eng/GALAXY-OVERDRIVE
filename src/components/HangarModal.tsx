import { useState } from 'react';
import { ArrowLeft, BatteryCharging, Crosshair, Gauge, Heart, Play, Shield, Zap } from 'lucide-react';
import { soundEngine } from '../game/audio';
import { PERMANENT_UPGRADES, SHIP_LIST, SHIP_SPECS } from '../game/ships';
import { getUpgradeCost } from '../game/storage';
import { PilotProfile, ShipId, UpgradeKey } from '../game/types';
import { ShipPreviewSvg } from './ShipPreviewSvg';

const STATION_ART_SRC = '/src/assets/images/orbital_recharge_station_1797108674241.jpg';
const HANGAR_IMG_SRC = '/src/assets/images/ship_vanguard_hangar_1797026412452.jpg';

interface HangarModalProps {
  profile: PilotProfile;
  onSelectShip: (shipId: ShipId) => void;
  onBuyPermanentFromBank: (key: UpgradeKey, cost: number) => void;
  onBack: () => void;
  onStartGame: () => void;
}

const ICONS: Record<UpgradeKey, typeof Crosshair> = {
  weapon: Crosshair,
  speed: Gauge,
  hull: Heart,
  shield: Shield,
  dash: Zap,
};

export function HangarModal({
  profile,
  onSelectShip,
  onBuyPermanentFromBank,
  onBack,
  onStartGame,
}: HangarModalProps) {
  const [bayView, setBayView] = useState<'station' | 'hangar'>('station');
  const [stationFailed, setStationFailed] = useState(false);
  const [hangarFailed, setHangarFailed] = useState(false);
  const [preChargeLevel, setPreChargeLevel] = useState(100);
  const [chargingPulse, setChargingPulse] = useState(false);

  const activeShip = SHIP_SPECS[profile.selectedShip];

  const handleTestCharge = () => {
    soundEngine.unlock();
    setChargingPulse(true);
    setPreChargeLevel(35);
    soundEngine.chargeTick(100);
    setTimeout(() => {
      setPreChargeLevel(100);
      soundEngine.chargeComplete();
    }, 320);
    setTimeout(() => {
      setChargingPulse(false);
    }, 650);
  };

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#050811]/92 backdrop-blur-sm p-4 sm:p-6 overflow-y-auto">
      <div className="w-full max-w-5xl bg-[#0D1321] border border-slate-800 rounded-xl shadow-2xl overflow-hidden my-auto">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 border-b border-slate-800 bg-[#0A101D]">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>
            <h2
              className="text-2xl font-bold tracking-tight text-slate-50"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Orbital Hangar & Recharge Bay
            </h2>
          </div>

          <div className="flex items-center gap-5">
            <div className="text-right">
              <div className="text-[11px] text-slate-400">Banked Score</div>
              <div className="text-lg font-bold font-mono tabular-nums text-amber-400">
                {profile.bankedScore.toLocaleString()}
              </div>
            </div>
            <button
              type="button"
              onClick={onStartGame}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm transition-colors whitespace-nowrap shrink-0"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>Launch Mission</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 p-6 max-h-[80vh] overflow-y-auto">
          {/* Left: Interactive Dock Bay + 6-Ship Fleet Picker */}
          <div className="lg:col-span-6 flex flex-col gap-4">
            {/* Bay Mode Switcher */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-1 rounded-lg bg-[#080D18] border border-slate-800">
                <button
                  type="button"
                  onClick={() => setBayView('station')}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                    bayView === 'station' ? 'bg-[#16223C] text-cyan-300' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Recharge Dock
                </button>
                <button
                  type="button"
                  onClick={() => setBayView('hangar')}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                    bayView === 'hangar' ? 'bg-[#16223C] text-amber-300' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Hangar Deck
                </button>
              </div>

              <button
                type="button"
                onClick={handleTestCharge}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/50 text-cyan-300 text-xs font-semibold transition-colors"
              >
                <BatteryCharging className="w-3.5 h-3.5" />
                <span>Test Charge Ship</span>
              </button>
            </div>

            {/* Visual Bay */}
            <div className="relative rounded-xl overflow-hidden border border-slate-800 aspect-[16/10] bg-slate-950">
              {bayView === 'station' ? (
                !stationFailed ? (
                  <img
                    src={STATION_ART_SRC}
                    alt="Orbital refueling and recharging station dock"
                    referrerPolicy="no-referrer"
                    onError={() => setStationFailed(true)}
                    className="w-full h-full object-cover opacity-75"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-cyan-950/60 to-slate-950" />
                )
              ) : !hangarFailed ? (
                <img
                  src={HANGAR_IMG_SRC}
                  alt="Starfighter parked inside orbital hangar bay"
                  referrerPolicy="no-referrer"
                  onError={() => setHangarFailed(true)}
                  className="w-full h-full object-cover opacity-80"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-slate-900 to-slate-950" />
              )}

              <div className="absolute inset-0 bg-gradient-to-t from-[#050811] via-[#050811]/35 to-transparent" />

              {/* Docked Ship Overlay */}
              <div className="absolute top-3 right-3 flex items-center gap-3 px-3 py-2 rounded-lg bg-[#080E1C]/85 border border-slate-700/80 backdrop-blur-sm">
                <div
                  className={`p-1.5 rounded-full border transition-all duration-300 ${
                    chargingPulse ? 'border-cyan-300 bg-cyan-500/25 scale-110' : 'border-cyan-500/40 bg-slate-900'
                  }`}
                >
                  <ShipPreviewSvg shipId={activeShip.id} className="w-10 h-10" />
                </div>
                <div className="text-xs font-mono tabular-nums">
                  <div className="text-cyan-300">Reactor {preChargeLevel}%</div>
                  <div className="text-slate-400">
                    Eff {Math.round(activeShip.chargeEfficiency * 100)}%
                  </div>
                </div>
              </div>

              <div className="absolute bottom-3 left-4 right-4">
                <div className="text-xs text-amber-400 font-medium">
                  {activeShip.role} · {activeShip.trait}
                </div>
                <div
                  className="text-2xl font-bold text-slate-50 leading-tight"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {activeShip.name}
                </div>
                <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">{activeShip.description}</p>
              </div>
            </div>

            {/* 6-Starship Class Grid */}
            <div>
              <div className="flex items-baseline justify-between mb-2">
                <span className="text-xs font-semibold text-slate-300">Fleet Classes (6 Types)</span>
                <span className="text-xs text-slate-400">All classes unlocked</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {SHIP_LIST.map((ship) => {
                  const selected = profile.selectedShip === ship.id;
                  return (
                    <button
                      key={ship.id}
                      type="button"
                      onClick={() => onSelectShip(ship.id)}
                      className={`flex items-center justify-between gap-2.5 p-2.5 rounded-lg border text-left transition-colors ${
                        selected
                          ? 'bg-[#142038] border-amber-400/90'
                          : 'bg-[#111827] border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <ShipPreviewSvg shipId={ship.id} className="w-9 h-9 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-100 truncate">{ship.name}</div>
                          <div className="text-[11px] text-slate-400 truncate">{ship.role}</div>
                        </div>
                      </div>
                      <div className="text-right font-mono text-[10px] tabular-nums text-slate-300 shrink-0">
                        <div>HP {ship.baseHp + profile.upgrades.hull}</div>
                        <div>SH {ship.baseShield + profile.upgrades.shield}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right: Permanent Upgrades */}
          <div className="lg:col-span-6 flex flex-col">
            <div className="flex items-baseline justify-between mb-3">
              <h3 className="text-sm font-semibold text-slate-100">Permanent Upgrades</h3>
              <span className="text-xs text-slate-400">
                Buy here with banked score or between waves
              </span>
            </div>

            <div className="space-y-3">
              {PERMANENT_UPGRADES.map((def) => {
                const level = profile.upgrades[def.key];
                const isMaxed = level >= def.maxLevel;
                const cost = getUpgradeCost(def.baseCost, def.costStep, level);
                const canAfford = !isMaxed && profile.bankedScore >= cost;
                const Icon = ICONS[def.key];

                return (
                  <div
                    key={def.key}
                    className="p-4 rounded-lg bg-[#121A2C] border border-slate-800/90 flex flex-col gap-3"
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
                        <p className="text-xs text-slate-400 mt-0.5">{def.description}</p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-1.5 flex-1">
                        {Array.from({ length: def.maxLevel }).map((_, idx) => (
                          <div
                            key={idx}
                            className={`h-2 flex-1 rounded-xs ${
                              idx < level ? 'bg-amber-400' : 'bg-slate-800'
                            }`}
                          />
                        ))}
                      </div>

                      <button
                        type="button"
                        disabled={!canAfford}
                        onClick={() => onBuyPermanentFromBank(def.key, cost)}
                        className={`px-3.5 py-1.5 rounded-md text-xs font-semibold font-mono tabular-nums transition-colors whitespace-nowrap shrink-0 ${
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
          </div>
        </div>
      </div>
    </div>
  );
}
