import { useCallback, useEffect, useRef, useState } from 'react';
import { Flame, Pause, Play, RotateCcw, Volume2, VolumeX, Wrench, Zap } from 'lucide-react';
import { HangarModal } from './components/HangarModal';
import { TacticalSidebar } from './components/TacticalSidebar';
import { TitleOverlay } from './components/TitleOverlay';
import { WaveShopModal } from './components/WaveShopModal';
import { soundEngine } from './game/audio';
import { ARENA_H, ARENA_W, GalaxyEngine } from './game/engine';
import { getMissionSpec } from './game/missions';
import { SHIP_SPECS } from './game/ships';
import { loadProfile, saveProfile } from './game/storage';
import {
  GameScreen,
  HudSnapshot,
  PilotProfile,
  RunSummary,
  ShipId,
  TacticalModuleId,
  UpgradeKey,
} from './game/types';

function createInitialHud(profile: PilotProfile): HudSnapshot {
  const spec = SHIP_SPECS[profile.selectedShip];
  const mission = getMissionSpec(1);
  const maxHp = spec.baseHp + profile.upgrades.hull;
  const maxShield = spec.baseShield + profile.upgrades.shield;
  return {
    score: 0,
    totalScoreEarned: 0,
    highScore: profile.highScore,
    wave: 1,
    waveKills: 0,
    waveTarget: 10,
    combo: 1,
    maxCombo: 1,
    hp: maxHp,
    maxHp,
    shield: maxShield,
    maxShield,
    energy: 100,
    isChargingInArena: false,
    dashReadyRatio: 1,
    novaCharge: 40,
    tripleSeconds: 0,
    rapidSeconds: 0,
    droneCount: spec.startsWithDrone ? 1 : 0,
    homingLevel: spec.startsWithMissiles ? 1 : 0,
    boss: null,
    enemiesDestroyed: 0,
    bossesDefeated: 0,
    missionCode: mission.missionCode,
    missionTitle: mission.missionTitle,
    sectorName: mission.sectorName,
    factionName: mission.factionName,
    bossSpecialName: mission.bossSpecialName,
    bossTelegraph: null,
    playerSpecialName: mission.playerSpecialName,
    playerSpecialDesc: mission.playerSpecialDesc,
  };
}

export default function App() {
  const [profile, setProfile] = useState<PilotProfile>(() => {
    const loaded = loadProfile();
    soundEngine.setMuted(loaded.muted);
    return loaded;
  });
  const [screen, setScreen] = useState<GameScreen>('TITLE_MENU');
  const [hud, setHud] = useState<HudSnapshot>(() => createInitialHud(profile));
  const [waveCompleted, setWaveCompleted] = useState<number>(1);
  const [runSummary, setRunSummary] = useState<RunSummary | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<GalaxyEngine | null>(null);
  const profileRef = useRef<PilotProfile>(profile);
  const screenRef = useRef<GameScreen>(screen);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  useEffect(() => {
    screenRef.current = screen;
  }, [screen]);

  const updateProfile = useCallback((updater: (prev: PilotProfile) => PilotProfile) => {
    setProfile((prev) => {
      const next = updater(prev);
      saveProfile(next);
      return next;
    });
  }, []);

  const handleToggleMute = useCallback(() => {
    soundEngine.unlock();
    updateProfile((prev) => {
      const muted = !prev.muted;
      soundEngine.setMuted(muted);
      return { ...prev, muted };
    });
  }, [updateProfile]);

  const handleTogglePause = useCallback(() => {
    const current = screenRef.current;
    if (current === 'PLAYING') {
      engineRef.current?.setScreen('PAUSED');
      setScreen('PAUSED');
      soundEngine.uiClick();
    } else if (current === 'PAUSED') {
      engineRef.current?.setScreen('PLAYING');
      setScreen('PLAYING');
      soundEngine.uiClick();
    }
  }, []);

  // Initialize Canvas Engine once
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new GalaxyEngine(canvas, {
      onHudUpdate: (snapshot) => {
        setHud(snapshot);
      },
      onWaveShopOpen: (clearedWave) => {
        setWaveCompleted(clearedWave);
        setScreen('WAVE_SHOP');
      },
      onGameOver: (summary) => {
        setRunSummary(summary);
        setScreen('GAME_OVER');
        updateProfile((prev) => ({
          ...prev,
          highScore: Math.max(prev.highScore, summary.totalScoreEarned),
          bestWave: Math.max(prev.bestWave, summary.waveReached),
          bankedScore: prev.bankedScore + summary.score,
          totalKills: prev.totalKills + summary.enemiesDestroyed,
          runsPlayed: prev.runsPlayed + 1,
        }));
      },
      onPauseToggleRequested: () => {
        handleTogglePause();
      },
      onMuteToggleRequested: () => {
        handleToggleMute();
      },
    });

    engineRef.current = engine;
    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, [handleToggleMute, handleTogglePause, updateProfile]);

  const handleSelectShip = useCallback(
    (shipId: ShipId) => {
      soundEngine.unlock();
      soundEngine.uiClick();
      updateProfile((prev) => ({ ...prev, selectedShip: shipId }));
    },
    [updateProfile]
  );

  const handleStartGame = useCallback(() => {
    soundEngine.unlock();
    soundEngine.uiClick();
    setRunSummary(null);
    setScreen('PLAYING');
    engineRef.current?.startRun(profileRef.current);
  }, []);

  const handleOpenHangar = useCallback(() => {
    soundEngine.unlock();
    soundEngine.uiClick();
    engineRef.current?.setScreen('HANGAR');
    setScreen('HANGAR');
  }, []);

  const handleReturnToTitle = useCallback(() => {
    soundEngine.uiClick();
    engineRef.current?.setScreen('TITLE_MENU');
    setScreen('TITLE_MENU');
  }, []);

  const handleToggleAutoFire = useCallback(() => {
    soundEngine.unlock();
    soundEngine.uiClick();
    updateProfile((prev) => {
      const autoFire = !prev.autoFire;
      engineRef.current?.setAutoFire(autoFire);
      return { ...prev, autoFire };
    });
  }, [updateProfile]);

  // Purchase permanent upgrade during Between-Wave Shop using current run score
  const handleBuyPermanentInWaveShop = useCallback(
    (key: UpgradeKey, cost: number) => {
      const currentProfile = profileRef.current;
      const currentLevel = currentProfile.upgrades[key];
      if (currentLevel >= 5) return;

      const updatedUpgrades = {
        ...currentProfile.upgrades,
        [key]: currentLevel + 1,
      };

      const ok = engineRef.current?.purchasePermanentUpgrade(key, cost, updatedUpgrades);
      if (ok) {
        updateProfile((prev) => ({
          ...prev,
          upgrades: {
            ...prev.upgrades,
            [key]: Math.min(5, prev.upgrades[key] + 1),
          },
        }));
      }
    },
    [updateProfile]
  );

  const handleBuyTacticalInWaveShop = useCallback((moduleId: TacticalModuleId, cost: number) => {
    engineRef.current?.purchaseTacticalModule(moduleId, cost);
  }, []);

  const handleContinueNextWave = useCallback(() => {
    soundEngine.uiClick();
    setScreen('PLAYING');
    engineRef.current?.launchNextWave();
  }, []);

  // Purchase permanent upgrade in Hangar using banked score from completed runs
  const handleBuyPermanentFromBank = useCallback(
    (key: UpgradeKey, cost: number) => {
      const current = profileRef.current;
      if (current.upgrades[key] >= 5 || current.bankedScore < cost) return;
      soundEngine.unlock();
      soundEngine.purchase();
      updateProfile((prev) => ({
        ...prev,
        bankedScore: prev.bankedScore - cost,
        upgrades: {
          ...prev.upgrades,
          [key]: Math.min(5, prev.upgrades[key] + 1),
        },
      }));
    },
    [updateProfile]
  );

  const isInRun = screen === 'PLAYING' || screen === 'PAUSED' || screen === 'WAVE_SHOP';

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#050811] text-slate-100 select-none">
      {/* Top HUD Bar */}
      <header className="h-14 shrink-0 flex items-center justify-between gap-4 px-4 sm:px-6 bg-[#090E1A] border-b border-slate-800/90 z-40">
        {/* Brand Wordmark */}
        <button
          type="button"
          onClick={handleReturnToTitle}
          className="text-xl font-extrabold tracking-wide text-slate-50 hover:text-amber-400 transition-colors whitespace-nowrap shrink-0"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          GALAXY OVERDRIVE
        </button>

        {/* Live Unboxed Telemetry */}
        <div className="flex items-center gap-2.5 sm:gap-4 text-xs sm:text-sm font-mono tabular-nums text-slate-300 overflow-hidden">
          {isInRun ? (
            <>
              <div className="whitespace-nowrap">
                <span className="text-slate-400 mr-1.5">Score</span>
                <span className="font-bold text-amber-400">{hud.score.toLocaleString()}</span>
              </div>
              <span aria-hidden="true" className="text-slate-700">·</span>
              <div className="whitespace-nowrap">
                <span className="text-slate-400 mr-1.5">Level</span>
                <span className="font-semibold text-slate-100">{hud.wave}</span>
                <span className="hidden lg:inline text-sky-300 ml-1.5">· {hud.missionTitle}</span>
              </div>
              {hud.combo > 1 && (
                <>
                  <span aria-hidden="true" className="text-slate-700 hidden sm:inline">·</span>
                  <div className="hidden sm:block whitespace-nowrap text-amber-300 font-semibold">
                    x{hud.combo} Combo
                  </div>
                </>
              )}
              <span aria-hidden="true" className="text-slate-700 hidden md:inline">·</span>
              <div className="hidden md:block whitespace-nowrap text-slate-400">
                Best {hud.highScore.toLocaleString()}
              </div>
            </>
          ) : (
            <div className="hidden sm:flex items-center gap-3 text-slate-400">
              <span>High Score {profile.highScore.toLocaleString()}</span>
              <span aria-hidden="true" className="text-slate-700">·</span>
              <span>Best Wave {profile.bestWave}</span>
            </div>
          )}
        </div>

        {/* Utility Controls */}
        <div className="flex items-center gap-2 shrink-0">
          {isInRun && (
            <button
              type="button"
              onClick={handleTogglePause}
              disabled={screen === 'WAVE_SHOP'}
              aria-label={screen === 'PAUSED' ? 'Resume game' : 'Pause game'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#121A2C] hover:bg-[#19243D] border border-slate-700/80 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
            >
              {screen === 'PAUSED' ? (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span className="hidden sm:inline">Resume</span>
                </>
              ) : (
                <>
                  <Pause className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Pause</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={profile.muted ? 'Unmute sound' : 'Mute sound'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#121A2C] hover:bg-[#19243D] border border-slate-700/80 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            {profile.muted ? (
              <>
                <VolumeX className="w-3.5 h-3.5 text-slate-400" />
                <span className="hidden sm:inline">Muted</span>
              </>
            ) : (
              <>
                <Volume2 className="w-3.5 h-3.5 text-sky-400" />
                <span className="hidden sm:inline">Sound</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="flex-1 flex min-h-0 relative overflow-hidden">
        {/* Arena Stage */}
        <main className="flex-1 relative flex flex-col items-center justify-center p-2 sm:p-4 min-w-0 min-h-0 bg-[#050811]">
          {/* Mobile Boss Health Banner */}
          {screen === 'PLAYING' && hud.boss && (
            <div className="lg:hidden w-full max-w-[560px] mb-2 px-3 py-2 rounded-lg bg-[#140C14] border border-rose-500/50">
              <div className="flex justify-between text-xs font-mono text-rose-200 mb-1">
                <span className="font-semibold truncate">{hud.boss.name}</span>
                <span className="tabular-nums shrink-0">
                  {hud.boss.hp}/{hud.boss.maxHp}
                </span>
              </div>
              <div className="h-2 w-full bg-slate-900 rounded-xs overflow-hidden">
                <div
                  className="h-full bg-rose-500"
                  style={{ width: `${Math.max(0, (hud.boss.hp / Math.max(1, hud.boss.maxHp)) * 100)}%` }}
                />
              </div>
            </div>
          )}

          {/* Game Canvas Frame */}
          <div className="relative flex-1 min-h-0 w-full flex items-center justify-center">
            <canvas
              ref={canvasRef}
              width={ARENA_W}
              height={ARENA_H}
              className="max-h-full max-w-full aspect-[760/880] rounded-lg border border-slate-800/90 bg-[#050811] shadow-2xl touch-none"
            />
          </div>

          {/* Mobile Compact HUD & Action Strip */}
          {screen === 'PLAYING' && (
            <div className="lg:hidden w-full max-w-[560px] mt-2 flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-[#0C1220] border border-slate-800/90">
              <div className="flex items-center gap-2.5 text-xs font-mono tabular-nums">
                <span className={hud.hp <= 1 ? 'text-rose-400 font-bold' : 'text-emerald-400'}>
                  Hull {hud.hp}/{hud.maxHp}
                </span>
                <span className="text-slate-600">·</span>
                <span className="text-sky-400">
                  SH {hud.shield}/{hud.maxShield}
                </span>
                <span className="text-slate-600">·</span>
                <span className={hud.isChargingInArena ? 'text-cyan-300 font-semibold' : 'text-amber-300'}>
                  {hud.energy}%
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => engineRef.current?.triggerDash()}
                  disabled={hud.dashReadyRatio < 0.99}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-sky-500/20 border border-sky-400/60 text-sky-200 text-xs font-semibold disabled:opacity-40 whitespace-nowrap"
                >
                  <Zap className="w-3.5 h-3.5" />
                  Dash
                </button>
                <button
                  type="button"
                  onClick={() => engineRef.current?.triggerNova()}
                  disabled={hud.novaCharge < 100}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-amber-500/20 border border-amber-400/70 text-amber-200 text-xs font-semibold disabled:opacity-40 whitespace-nowrap"
                >
                  <Flame className="w-3.5 h-3.5" />
                  {hud.playerSpecialName.split(' ')[0]} {hud.novaCharge}%
                </button>
              </div>
            </div>
          )}

          {/* Screen Overlays */}
          {screen === 'TITLE_MENU' && (
            <TitleOverlay
              profile={profile}
              onSelectShip={handleSelectShip}
              onStartGame={handleStartGame}
              onOpenHangar={handleOpenHangar}
            />
          )}

          {screen === 'HANGAR' && (
            <HangarModal
              profile={profile}
              onSelectShip={handleSelectShip}
              onBuyPermanentFromBank={handleBuyPermanentFromBank}
              onBack={handleReturnToTitle}
              onStartGame={handleStartGame}
            />
          )}

          {screen === 'WAVE_SHOP' && (
            <WaveShopModal
              waveCompleted={waveCompleted}
              hud={hud}
              shipId={profile.selectedShip}
              upgrades={profile.upgrades}
              onRefillStation={(target) => engineRef.current?.refillAtStation(target)}
              onBuyPermanent={handleBuyPermanentInWaveShop}
              onBuyTactical={handleBuyTacticalInWaveShop}
              onContinue={handleContinueNextWave}
            />
          )}

          {screen === 'PAUSED' && (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#050811]/82 backdrop-blur-sm p-4">
              <div className="w-full max-w-sm bg-[#0D1321] border border-slate-800 rounded-xl p-6 text-center shadow-2xl">
                <h2
                  className="text-3xl font-bold text-slate-50"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Mission Paused
                </h2>
                <p className="text-xs text-slate-400 mt-1 font-mono tabular-nums">
                  Wave {hud.wave} · Available Score {hud.score.toLocaleString()}
                </p>

                <div className="mt-6 flex flex-col gap-2.5">
                  <button
                    type="button"
                    onClick={handleTogglePause}
                    className="w-full py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm transition-colors"
                  >
                    Resume
                  </button>
                  <button
                    type="button"
                    onClick={handleStartGame}
                    className="w-full py-2.5 px-4 rounded-lg bg-[#141D31] hover:bg-[#1B2742] border border-slate-700/80 text-slate-100 font-medium text-sm transition-colors"
                  >
                    Restart Run
                  </button>
                  <button
                    type="button"
                    onClick={handleReturnToTitle}
                    className="w-full py-2.5 px-4 rounded-lg bg-transparent hover:bg-slate-800/60 text-slate-400 hover:text-slate-200 font-medium text-sm transition-colors"
                  >
                    Main Menu
                  </button>
                </div>
              </div>
            </div>
          )}

          {screen === 'GAME_OVER' && runSummary && (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#050811]/88 backdrop-blur-sm p-4">
              <div className="w-full max-w-md bg-[#0D1321] border border-slate-800 rounded-xl overflow-hidden shadow-2xl">
                <div className="px-6 py-5 border-b border-slate-800 bg-[#0A101D]">
                  <div className="text-xs font-medium text-rose-400">
                    Hull Destroyed · {SHIP_SPECS[runSummary.shipUsed].name}
                  </div>
                  <h2
                    className="text-4xl font-extrabold text-slate-50 mt-0.5"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    MISSION OVER
                  </h2>
                  {runSummary.isNewBest && (
                    <div className="text-xs font-semibold text-amber-400 mt-1">
                      New High Score Record
                    </div>
                  )}
                </div>

                <div className="p-6 space-y-5">
                  <div className="grid grid-cols-2 gap-4 font-mono tabular-nums">
                    <div>
                      <div className="text-[11px] text-slate-400">Total Score Earned</div>
                      <div className="text-2xl font-bold text-amber-400 mt-0.5">
                        {runSummary.totalScoreEarned.toLocaleString()}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">Best Score</div>
                      <div className="text-2xl font-bold text-slate-100 mt-0.5">
                        {runSummary.highScore.toLocaleString()}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">Wave Reached</div>
                      <div className="text-lg font-semibold text-slate-100">
                        Wave {runSummary.waveReached}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">Enemies Destroyed</div>
                      <div className="text-lg font-semibold text-slate-100">
                        {runSummary.enemiesDestroyed}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">Bosses Defeated</div>
                      <div className="text-lg font-semibold text-slate-100">
                        {runSummary.bossesDefeated}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">Unspent Score Banked</div>
                      <div className="text-lg font-semibold text-emerald-400">
                        +{runSummary.score.toLocaleString()}
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={handleStartGame}
                      className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm transition-colors whitespace-nowrap"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>Play Again</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleOpenHangar}
                      className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#141D31] hover:bg-[#1C2842] border border-slate-700/80 text-slate-100 font-semibold text-sm transition-colors whitespace-nowrap"
                    >
                      <Wrench className="w-4 h-4 text-amber-400" />
                      <span>Hangar</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleReturnToTitle}
                      className="w-full py-2 text-xs font-medium text-slate-400 hover:text-slate-200 transition-colors"
                    >
                      Return to Main Menu
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>

        {/* Desktop Right Tactical Sidebar (visible during missions) */}
        {(isInRun || screen === 'GAME_OVER') && (
          <TacticalSidebar
            hud={hud}
            shipId={profile.selectedShip}
            upgrades={profile.upgrades}
            autoFire={profile.autoFire}
            isPlaying={screen === 'PLAYING'}
            onToggleAutoFire={handleToggleAutoFire}
            onTriggerDash={() => engineRef.current?.triggerDash()}
            onTriggerNova={() => engineRef.current?.triggerNova()}
          />
        )}
      </div>
    </div>
  );
}
