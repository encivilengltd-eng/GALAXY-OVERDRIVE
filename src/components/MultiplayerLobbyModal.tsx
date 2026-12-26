import { useEffect, useState } from 'react';
import { ArrowLeft, Check, Cloud, Copy, LogIn, Play, RefreshCw, Server, Users } from 'lucide-react';
import type { MpConnectionStatus, MpTransportMode } from '../game/multiplayerClient';
import { MP_MAX_PLAYERS, type MpRoomSnapshot } from '../game/multiplayerTypes';
import { SHIP_LIST, SHIP_SPECS } from '../game/ships';
import type { PilotProfile, ShipId } from '../game/types';
import { ShipPreviewSvg } from './ShipPreviewSvg';

interface MultiplayerLobbyModalProps {
  profile: PilotProfile;
  callsign: string;
  initialRoomCode: string;
  connectionStatus: MpConnectionStatus;
  transportMode: MpTransportMode;
  authReady: boolean;
  isSignedIn: boolean;
  serverUrl: string;
  hasCustomServerUrl: boolean;
  room: MpRoomSnapshot | null;
  localPlayerId: string | null;
  errorMessage: string | null;
  busy: boolean;
  onChangeCallsign: (next: string) => void;
  onSelectShip: (shipId: ShipId) => void;
  onCreateRoom: () => void;
  onJoinRoom: (code: string) => void;
  onSignInGoogle: () => void;
  onToggleReady: (ready: boolean) => void;
  onStartMatch: () => void;
  onLeaveRoom: () => void;
  onSaveServerUrl: (rawUrl: string) => void;
  onUseCloudMode: () => void;
  onRetryConnection: () => void;
  onBack: () => void;
}

export function MultiplayerLobbyModal({
  profile,
  callsign,
  initialRoomCode,
  connectionStatus,
  transportMode,
  authReady,
  isSignedIn,
  serverUrl,
  hasCustomServerUrl,
  room,
  localPlayerId,
  errorMessage,
  busy,
  onChangeCallsign,
  onSelectShip,
  onCreateRoom,
  onJoinRoom,
  onSignInGoogle,
  onToggleReady,
  onStartMatch,
  onLeaveRoom,
  onSaveServerUrl,
  onUseCloudMode,
  onRetryConnection,
  onBack,
}: MultiplayerLobbyModalProps) {
  const [joinCode, setJoinCode] = useState(initialRoomCode);
  const [copied, setCopied] = useState(false);
  const [showServerPanel, setShowServerPanel] = useState(false);
  const [serverDraft, setServerDraft] = useState(hasCustomServerUrl ? serverUrl : '');

  useEffect(() => {
    setJoinCode(initialRoomCode);
  }, [initialRoomCode]);

  useEffect(() => {
    setServerDraft(hasCustomServerUrl ? serverUrl : '');
  }, [hasCustomServerUrl, serverUrl]);

  const isCloud = transportMode === 'cloud';
  const needsCloudAuth = isCloud && (!authReady || !isSignedIn);
  const isUnavailable = !isCloud && connectionStatus === 'unavailable';
  const showServerSettings = !room && (isUnavailable || showServerPanel);

  const localPlayer = room?.players.find((p) => p.id === localPlayerId) ?? null;
  const isHost = Boolean(room && localPlayerId && room.hostId === localPlayerId);
  const allNonHostReady =
    room ? room.players.every((p) => p.isHost || p.ready) : false;

  const handleCopyInvite = async () => {
    if (!room) return;
    const url = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(room.code)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6);
    if (!cleaned) return;
    onJoinRoom(cleaned);
  };

  const activeShip = SHIP_SPECS[profile.selectedShip];

  return (
    <div
      className="absolute inset-0 z-30 flex items-center justify-center bg-[#050811]/90 backdrop-blur-sm p-4 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Co-Op Squadron Multiplayer Lobby"
    >
      <div className="w-full max-w-4xl bg-[#0D1321] border border-slate-800 rounded-xl shadow-2xl overflow-hidden my-auto">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-6 py-4 border-b border-slate-800/90 bg-[#0A101D]">
          <div>
            <div className="text-xs font-medium text-sky-400">
              {room ? `Squadron Room ${room.code} · ${room.players.length}/${MP_MAX_PLAYERS} Pilots` : 'Online Co-Op Squadron (Up to 4 Pilots)'}
            </div>
            <h2
              className="text-3xl font-bold tracking-tight text-slate-50 mt-0.5"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {room ? 'Flight Staging Bay' : 'Co-Op Multiplayer'}
            </h2>
          </div>

          <div className="flex items-center gap-2.5">
            {connectionStatus === 'reconnecting' && (
              <span className="text-xs font-mono text-amber-400">Reconnecting...</span>
            )}
            {!room && (
              <button
                type="button"
                onClick={() => setShowServerPanel((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#141D31] hover:bg-[#1C2842] border border-slate-700/80 text-slate-300 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <Server className="w-3.5 h-3.5 text-sky-400" />
                <span className="hidden sm:inline">Server</span>
              </button>
            )}
            <button
              type="button"
              onClick={room ? onLeaveRoom : onBack}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#141D31] hover:bg-[#1C2842] border border-slate-700/80 text-slate-200 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{room ? 'Leave Room' : 'Main Menu'}</span>
            </button>
          </div>
        </div>

        <div className="p-6 space-y-6">
          {showServerSettings && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onSaveServerUrl(serverDraft);
              }}
              className={`p-4 rounded-xl border space-y-3 ${
                isUnavailable
                  ? 'bg-amber-950/25 border-amber-500/45'
                  : 'bg-[#0A101D] border-slate-800'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-slate-100">
                    {isUnavailable ? 'Multiplayer Server Not Available on This Host' : 'Multiplayer Server Endpoint'}
                  </h3>
                  <p className="text-xs text-slate-300 leading-relaxed max-w-2xl">
                    {isCloud
                      ? 'Cloud Co-Op is active and works directly on this site with no extra server setup. Optionally enter a custom WebSocket server URL below to switch modes.'
                      : isUnavailable
                        ? 'No WebSocket server responded at this URL. Switch to built-in Cloud Co-Op to play immediately, or enter a working WSS server URL.'
                        : 'Connected via WebSocket mode. Leave blank to use the built-in server on this host, or switch to Cloud Co-Op.'}
                  </p>
                  <div className="text-[11px] font-mono text-slate-400 break-all">
                    Active mode:{' '}
                    <span className="text-emerald-300">
                      {isCloud ? 'Cloud Co-Op (Live)' : `WebSocket (${serverUrl})`}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {!isCloud && (
                    <button
                      type="button"
                      onClick={() => {
                        onUseCloudMode();
                        setShowServerPanel(false);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-xs font-semibold text-emerald-200 transition-colors whitespace-nowrap"
                    >
                      <Cloud className="w-3.5 h-3.5" />
                      <span>Use Cloud Co-Op</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onRetryConnection}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#141D31] hover:bg-[#1C2842] border border-slate-700/80 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Retry</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <input
                  type="text"
                  value={serverDraft}
                  onChange={(e) => setServerDraft(e.target.value)}
                  placeholder="Optional: wss://your-server.onrender.com/ws"
                  aria-label="Custom multiplayer WebSocket server URL"
                  className="flex-1 px-3.5 py-2 rounded-lg bg-[#090F1C] border border-slate-700/80 text-xs font-mono text-slate-100 placeholder-slate-500 focus:outline-none focus:border-sky-400"
                />
                <div className="flex items-center gap-2">
                  {hasCustomServerUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setServerDraft('');
                        onSaveServerUrl('');
                      }}
                      className="px-3 py-2 rounded-lg bg-[#141D31] hover:bg-[#1C2842] border border-slate-700/80 text-xs font-medium text-slate-300 whitespace-nowrap"
                    >
                      Use Default
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={busy || !serverDraft.trim()}
                    className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 font-bold text-xs whitespace-nowrap"
                  >
                    Save &amp; Connect
                  </button>
                </div>
              </div>
            </form>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="px-4 py-3 rounded-lg bg-rose-950/60 border border-rose-500/50 text-xs text-rose-200"
            >
              {errorMessage}
            </div>
          )}

          {!room ? (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
              {/* Left: Pilot Callsign & Create / Join Controls */}
              <div className="md:col-span-6 space-y-5">
                {needsCloudAuth ? (
                  <div className="p-6 rounded-xl bg-[#0A101D] border border-slate-800 space-y-4 text-center">
                    <div className="w-12 h-12 rounded-xl bg-sky-500/15 border border-sky-400/40 flex items-center justify-center mx-auto">
                      <Cloud className="w-6 h-6 text-sky-400" />
                    </div>
                    <div className="space-y-1.5">
                      <h3 className="text-base font-bold text-slate-50">
                        {authReady ? 'Sign In to Play Cloud Co-Op' : 'Connecting Cloud Co-Op...'}
                      </h3>
                      <p className="text-xs text-slate-300 leading-relaxed">
                        Sign in with Google to host or join live 4-player squadron rooms right from
                        your browser — no extra server setup needed.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy || !authReady}
                      onClick={onSignInGoogle}
                      className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold text-sm transition-colors whitespace-nowrap"
                    >
                      <LogIn className="w-4 h-4" />
                      <span>{busy ? 'Signing in...' : 'Sign In with Google'}</span>
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="space-y-1.5">
                      <label htmlFor="mp-callsign" className="block text-xs font-semibold text-slate-200">
                        Pilot Callsign
                      </label>
                      <input
                        id="mp-callsign"
                        type="text"
                        maxLength={16}
                        value={callsign}
                        onChange={(e) => onChangeCallsign(e.target.value)}
                        placeholder="Commander"
                        className="w-full px-3.5 py-2.5 rounded-lg bg-[#090F1C] border border-slate-700/80 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-400"
                      />
                    </div>

                    <div className="p-4 rounded-xl bg-[#0A101D] border border-slate-800 space-y-3">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-100">Host a New Squadron</h3>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Creates a private 5-character room code for up to 4 friends. Enemies and commanders scale with your squad size.
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={onCreateRoom}
                        className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold text-sm transition-colors whitespace-nowrap"
                      >
                        <Users className="w-4 h-4" />
                        <span>{busy ? 'Creating Room...' : 'Create Squadron Room'}</span>
                      </button>
                    </div>

                    <form
                      onSubmit={handleJoinSubmit}
                      className="p-4 rounded-xl bg-[#0A101D] border border-slate-800 space-y-3"
                    >
                      <div>
                        <h3 className="text-sm font-semibold text-slate-100">Join with Room Code</h3>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Enter a friend&apos;s room code or open their invite link directly.
                        </p>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <input
                          type="text"
                          maxLength={6}
                          value={joinCode}
                          onChange={(e) =>
                            setJoinCode(e.target.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6))
                          }
                          placeholder="ABC12"
                          aria-label="Room code"
                          className="flex-1 px-3.5 py-2.5 rounded-lg bg-[#090F1C] border border-slate-700/80 text-sm font-mono tracking-widest text-slate-100 placeholder-slate-600 uppercase focus:outline-none focus:border-sky-400"
                        />
                        <button
                          type="submit"
                          disabled={busy || joinCode.trim().length < 4}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 font-bold text-sm transition-colors whitespace-nowrap shrink-0"
                        >
                          <LogIn className="w-4 h-4" />
                          <span>Join Room</span>
                        </button>
                      </div>
                    </form>
                  </>
                )}
              </div>

              {/* Right: Select Your Ship Class */}
              <div className="md:col-span-6 p-4 rounded-xl bg-[#0A101D] border border-slate-800 flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <div className="flex items-baseline justify-between">
                    <h3 className="text-sm font-semibold text-slate-100">Your Starfighter</h3>
                    <span className="text-xs text-amber-400 font-medium">{activeShip.role}</span>
                  </div>

                  <div className="flex items-center gap-4 p-3 rounded-lg bg-[#0F172A] border border-slate-800/80">
                    <ShipPreviewSvg shipId={activeShip.id} className="w-16 h-16 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-base font-bold text-slate-50 truncate">{activeShip.name}</div>
                      <div className="text-xs text-slate-400 mt-0.5">{activeShip.trait}</div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-300 mt-1">
                        Hull {activeShip.baseHp + profile.upgrades.hull} · Shield{' '}
                        {activeShip.baseShield + profile.upgrades.shield}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    {SHIP_LIST.map((ship) => {
                      const selected = profile.selectedShip === ship.id;
                      const short = ship.id === 'valkyrie' ? 'Valkyrie' : ship.name.split(' ')[0];
                      return (
                        <button
                          key={ship.id}
                          type="button"
                          onClick={() => onSelectShip(ship.id)}
                          className={`py-2 px-2 rounded-md text-xs font-semibold border transition-colors whitespace-nowrap truncate ${
                            selected
                              ? 'bg-[#17233E] text-amber-400 border-amber-400/60'
                              : 'bg-[#0D1526] text-slate-400 border-slate-800 hover:text-slate-200'
                          }`}
                        >
                          {short}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="text-xs text-slate-400 leading-relaxed pt-3 border-t border-slate-800/80">
                  Your permanent upgrades apply in Co-Op. Fly beside downed allies to emit a rescue tether and revive them mid-wave.
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Room Code & Copy Invite */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-[#0A101D] border border-slate-800">
                <div>
                  <div className="text-xs text-slate-400">Share Room Code</div>
                  <div className="text-3xl font-extrabold font-mono tracking-[0.2em] text-amber-400 tabular-nums mt-0.5">
                    {room.code}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#141D31] hover:bg-[#1C2842] border border-slate-700/80 text-xs font-semibold text-slate-100 transition-colors whitespace-nowrap shrink-0"
                >
                  {copied ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-400" />
                      <span>Invite Link Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4 text-sky-400" />
                      <span>Copy Invite Link</span>
                    </>
                  )}
                </button>
              </div>

              {/* 4 Squadron Pilot Slots */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {Array.from({ length: MP_MAX_PLAYERS }).map((_, slotIdx) => {
                  const p = room.players[slotIdx];
                  if (!p) {
                    return (
                      <div
                        key={`empty-${slotIdx}`}
                        className="p-4 rounded-xl border border-dashed border-slate-800 bg-[#090F1C]/60 flex flex-col items-center justify-center min-h-[168px] text-center"
                      >
                        <div className="text-xs font-medium text-slate-500">Slot {slotIdx + 1} Open</div>
                        <div className="text-[11px] text-slate-600 mt-1">Share code {room.code}</div>
                      </div>
                    );
                  }
                  const ship = SHIP_SPECS[p.shipId];
                  const isMe = p.id === localPlayerId;
                  return (
                    <div
                      key={p.id}
                      className="p-4 rounded-xl border bg-[#0E1628] flex flex-col items-center text-center gap-2.5 min-h-[168px]"
                      style={{ borderColor: isMe ? p.color : 'rgba(51,65,85,0.8)' }}
                    >
                      <div className="w-full flex items-center justify-between text-[11px] font-mono">
                        <span style={{ color: p.color }} className="font-semibold">
                          {p.isHost ? 'Host' : `Pilot ${slotIdx + 1}`}
                        </span>
                        <span className={p.isHost || p.ready ? 'text-emerald-400' : 'text-slate-400'}>
                          {p.isHost ? 'Lead' : p.ready ? 'Ready' : 'Waiting'}
                        </span>
                      </div>

                      <ShipPreviewSvg shipId={p.shipId} className="w-14 h-14" />

                      <div className="w-full min-w-0">
                        <div className="text-sm font-bold text-slate-50 truncate">
                          {p.name} {isMe ? '(You)' : ''}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate">{ship.name}</div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Quick Ship Switcher inside Lobby */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800/80">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-slate-400 mr-1.5">Ship:</span>
                  {SHIP_LIST.map((ship) => {
                    const selected = profile.selectedShip === ship.id;
                    const short = ship.id === 'valkyrie' ? 'Valkyrie' : ship.name.split(' ')[0];
                    return (
                      <button
                        key={ship.id}
                        type="button"
                        onClick={() => onSelectShip(ship.id)}
                        className={`px-2.5 py-1.5 rounded-md text-xs font-semibold border transition-colors whitespace-nowrap ${
                          selected
                            ? 'bg-[#17233E] text-amber-400 border-amber-400/60'
                            : 'bg-[#090F1C] text-slate-400 border-slate-800 hover:text-slate-200'
                        }`}
                      >
                        {short}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2.5">
                  {!isHost && localPlayer && (
                    <button
                      type="button"
                      onClick={() => onToggleReady(!localPlayer.ready)}
                      className={`px-5 py-2.5 rounded-lg text-sm font-bold transition-colors whitespace-nowrap ${
                        localPlayer.ready
                          ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                          : 'bg-sky-500 hover:bg-sky-400 text-slate-950'
                      }`}
                    >
                      {localPlayer.ready ? 'Ready — Click to Cancel' : 'Mark Ready'}
                    </button>
                  )}

                  {isHost && (
                    <button
                      type="button"
                      onClick={onStartMatch}
                      className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm transition-colors whitespace-nowrap"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      <span>
                        {allNonHostReady ? 'Start Co-Op Mission' : 'Launch Now'}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
