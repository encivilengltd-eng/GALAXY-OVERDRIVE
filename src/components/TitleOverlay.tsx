import { useEffect, useState } from 'react';
import { Play, Shield, Trophy, Users, Wrench, Zap } from 'lucide-react';
import { SHIP_LIST, SHIP_SPECS } from '../game/ships';
import { PilotProfile, ShipId } from '../game/types';
import { ShipPreviewSvg } from './ShipPreviewSvg';

const HERO_BACKDROP_SRC = '/src/assets/images/hero_space_backdrop_1797026411880.jpg';

interface TitleOverlayProps {
  profile: PilotProfile;
  onSelectShip: (shipId: ShipId) => void;
  onStartGame: () => void;
  onOpenMultiplayer: () => void;
  onOpenHangar: () => void;
  onOpenPilotWall: () => void;
}

export function TitleOverlay({
  profile,
  onSelectShip,
  onStartGame,
  onOpenMultiplayer,
  onOpenHangar,
  onOpenPilotWall,
}: TitleOverlayProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Enter' || e.code === 'Space') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'BUTTON' || tag === 'A') return;
        e.preventDefault();
        onStartGame();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onStartGame]);

  const totalUpgradeLevels =
    profile.upgrades.weapon +
    profile.upgrades.speed +
    profile.upgrades.hull +
    profile.upgrades.shield +
    profile.upgrades.dash;

  const activeShip = SHIP_SPECS[profile.selectedShip];

  const effectiveStats = [
    {
      label: 'Firepower',
      value: Math.min(10, activeShip.stats.firepower + profile.upgrades.weapon * 0.5),
      color: 'bg-amber-400',
    },
    {
      label: 'Speed',
      value: Math.min(10, activeShip.stats.speed + profile.upgrades.speed * 0.5),
      color: 'bg-sky-400',
    },
    {
      label: 'Armor',
      value: Math.min(10, activeShip.stats.armor + (profile.upgrades.hull + profile.upgrades.shield) * 0.35),
      color: 'bg-emerald-400',
    },
    {
      label: 'Handling',
      value: Math.min(10, activeShip.stats.handling + profile.upgrades.dash * 0.4),
      color: 'bg-slate-200',
    },
  ];

  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center p-5 sm:p-8 lg:p-12 overflow-y-auto">
      {/* Full-bleed atmospheric deep space backdrop */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        {!imgFailed ? (
          <img
            src={HERO_BACKDROP_SRC}
            alt="Deep space planetary horizon backdrop"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover object-center opacity-70 animate-backdrop-drift"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-b from-[#081020] via-[#060B17] to-[#050811]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-[#050811]/95 via-[#050811]/70 to-[#050811]/55" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#050811] via-transparent to-[#050811]/60" />
      </div>

      {/* Main 2-Column Command Composition */}
      <div className="relative z-10 w-full max-w-5xl my-auto grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
        {/* Left Column: Hero Title, Record & Launch Controls */}
        <div className="lg:col-span-7 flex flex-col items-start text-left">
          <div className="flex flex-wrap items-center gap-2.5 text-xs font-mono text-slate-300 mb-4 tabular-nums">
            <span>High Score {profile.highScore.toLocaleString()}</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>Best Wave {profile.bestWave}</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>Upgrades {totalUpgradeLevels}/25</span>
            {profile.bankedScore > 0 && (
              <>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className="text-amber-400 font-semibold">
                  Banked {profile.bankedScore.toLocaleString()}
                </span>
              </>
            )}
          </div>

          <h1
            className="text-6xl sm:text-7xl lg:text-8xl font-extrabold tracking-tight leading-[0.88] text-balance"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            <span className="block text-slate-50">GALAXY</span>
            <span className="block text-amber-400">OVERDRIVE</span>
          </h1>

          <p className="mt-5 text-sm sm:text-base text-slate-300 max-w-lg leading-relaxed">
            Fly realistic orbital sorties from Low-Earth Orbit to the Deep Void, battle new enemy
            factions and commanders every level, and unlock evolving special attacks as you upgrade.
          </p>

          {/* Primary & Secondary Launch Actions */}
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onStartGame}
              className="inline-flex items-center gap-2.5 px-7 py-3.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm tracking-wide transition-colors whitespace-nowrap shrink-0 shadow-lg shadow-amber-500/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>Launch Mission</span>
            </button>

            <button
              type="button"
              onClick={onOpenMultiplayer}
              className="inline-flex items-center gap-2 px-5 py-3.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/60 text-sky-200 font-semibold text-sm transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
            >
              <Users className="w-4 h-4 text-sky-400" />
              <span>Co-Op Multiplayer</span>
            </button>

            <button
              type="button"
              onClick={onOpenHangar}
              className="inline-flex items-center gap-2 px-5 py-3.5 rounded-lg bg-[#0E1628]/90 hover:bg-[#16223D] border border-slate-700/80 text-slate-100 font-semibold text-sm transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-400"
            >
              <Wrench className="w-4 h-4 text-amber-400" />
              <span>Hangar</span>
            </button>

            <button
              type="button"
              onClick={onOpenPilotWall}
              className="inline-flex items-center gap-2 px-5 py-3.5 rounded-lg bg-[#0E1628]/90 hover:bg-[#16223D] border border-amber-400/40 text-amber-200 font-semibold text-sm transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
            >
              <Trophy className="w-4 h-4 text-amber-400" />
              <span>Pilot Wall</span>
            </button>
          </div>

          {/* Clean Controls Strip */}
          <div className="mt-8 pt-4 border-t border-slate-800/80 w-full flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-400">
            <span>
              <strong className="text-slate-200 font-medium">WASD / Arrows</strong> Fly
            </span>
            <span aria-hidden="true" className="text-slate-700">·</span>
            <span>
              <strong className="text-slate-200 font-medium">Space / Click</strong> Fire
            </span>
            <span aria-hidden="true" className="text-slate-700">·</span>
            <span>
              <strong className="text-slate-200 font-medium">Shift</strong> Hyper-Dash
            </span>
            <span aria-hidden="true" className="text-slate-700">·</span>
            <span>
              <strong className="text-slate-200 font-medium">E</strong> EMP Nova
            </span>
            <span aria-hidden="true" className="text-slate-700">·</span>
            <span>
              <strong className="text-slate-200 font-medium">Enter</strong> Quick Launch
            </span>
          </div>
        </div>

        {/* Right Column: Interactive 6-Class Starfighter Showcase */}
        <div className="lg:col-span-5 bg-[#0B1120]/90 backdrop-blur-md border border-slate-800/90 rounded-xl overflow-hidden shadow-2xl">
          {/* 6-Class Selector Grid (3x2) */}
          <div className="grid grid-cols-3 gap-1 p-1.5 bg-[#070B15] border-b border-slate-800/90">
            {SHIP_LIST.map((ship) => {
              const selected = profile.selectedShip === ship.id;
              const label = ship.id === 'valkyrie' ? 'Valkyrie' : ship.name.split(' ')[0];
              return (
                <button
                  key={ship.id}
                  type="button"
                  onClick={() => onSelectShip(ship.id)}
                  className={`py-2 px-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap truncate focus-visible:outline-2 focus-visible:outline-amber-400 ${
                    selected
                      ? 'bg-[#16213A] text-amber-400 border border-amber-400/40'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {/* Live Starfighter Stage */}
          <div className="relative px-6 pt-6 pb-4 flex flex-col items-center justify-center bg-gradient-to-b from-[#0E172B] to-[#0B1120] border-b border-slate-800/80 overflow-hidden">
            <svg
              viewBox="0 0 220 220"
              className="w-40 h-40 text-slate-700/40 pointer-events-none"
              aria-hidden="true"
            >
              <circle cx="110" cy="110" r="96" fill="none" stroke="currentColor" strokeWidth="1" strokeDasharray="4 6" />
              <circle cx="110" cy="110" r="64" fill="none" stroke="currentColor" strokeWidth="1" />
              <line x1="110" y1="6" x2="110" y2="214" stroke="currentColor" strokeWidth="0.75" />
              <line x1="6" y1="110" x2="214" y2="110" stroke="currentColor" strokeWidth="0.75" />
            </svg>

            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="animate-ship-hover">
                <ShipPreviewSvg
                  shipId={activeShip.id}
                  className="w-28 h-28 drop-shadow-[0_12px_24px_rgba(56,189,248,0.22)]"
                />
              </div>
            </div>
          </div>

          {/* Class Details & Telemetry Bars */}
          <div className="p-5 space-y-3.5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-amber-400">{activeShip.role}</div>
                <h2
                  className="text-2xl font-bold text-slate-50 leading-tight"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {activeShip.name}
                </h2>
              </div>

              <div className="text-right font-mono text-xs tabular-nums text-slate-300 space-y-0.5 shrink-0">
                <div className="text-emerald-400">Hull {activeShip.baseHp + profile.upgrades.hull}</div>
                <div className="flex items-center gap-1 justify-end text-sky-400">
                  <Shield className="w-3 h-3" />
                  <span>Shield {activeShip.baseShield + profile.upgrades.shield}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-300">
              <Zap className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span>{activeShip.trait}</span>
            </div>

            <div className="space-y-2 pt-1">
              {effectiveStats.map((stat) => (
                <div key={stat.label} className="grid grid-cols-12 items-center gap-3 text-xs">
                  <span className="col-span-4 text-slate-400">{stat.label}</span>
                  <div className="col-span-6 h-1.5 bg-slate-800 rounded-xs overflow-hidden">
                    <div
                      className={`h-full ${stat.color} transition-all duration-200`}
                      style={{ width: `${Math.round((stat.value / 10) * 100)}%` }}
                    />
                  </div>
                  <span className="col-span-2 text-right font-mono tabular-nums text-slate-300">
                    {stat.value.toFixed(1)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
