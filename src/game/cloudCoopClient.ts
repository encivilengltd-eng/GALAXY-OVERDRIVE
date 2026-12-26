import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  auth,
  db,
  getFriendlyFirestoreMessage,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import { HostRoomSimulation } from './hostRoomSim';
import type { MultiplayerClientHandlers, MpConnectionStatus } from './multiplayerClient';
import {
  MP_COLORS,
  MP_MAX_PLAYERS,
  type ClientToServerMessage,
  type MpPlayerShot,
  type MpRoomSnapshot,
  type ServerToClientMessage,
} from './multiplayerTypes';
import type { PlayerSpecialId } from './missions';
import type { ShipId } from './types';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

function generateRoomCode(): string {
  const bytes = new Uint8Array(5);
  crypto.getRandomValues(bytes);
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += CODE_CHARS[bytes[i] % CODE_CHARS.length];
  }
  return code;
}

function sanitizeCode(raw: string): string {
  return raw.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6);
}

function sanitizeName(raw: string): string {
  const cleaned = raw.replace(/[\r\n\t<>]/g, '').trim().slice(0, 16);
  return cleaned.length > 0 ? cleaned : 'Pilot';
}

function clampNum(raw: number, min: number, max: number): number {
  if (!Number.isFinite(raw)) return min;
  return Math.max(min, Math.min(max, raw));
}

interface CloudPlayerDoc {
  sessionId: string;
  ownerId: string;
  name: string;
  shipId: ShipId;
  color: string;
  maxHp: number;
  maxShield: number;
  ready: boolean;
  nextWaveReady: boolean;
  x: number;
  y: number;
  tilt: number;
  dashing: boolean;
  hp: number;
  shield: number;
  alive: boolean;
  score: number;
}

interface PeerLink {
  pc: RTCPeerConnection;
  dc: RTCDataChannel | null;
  open: boolean;
}

/**
 * Serverless Co-Op multiplayer transport powered by the app's Firebase Firestore
 * database. Runs natively on static hosts like Vercel with zero extra server setup.
 *
 * - Lobby & presence sync via Firestore room/player documents.
 * - Live gameplay uses direct WebRTC DataChannels (20Hz, low latency, zero quota burn)
 *   with automatic Firestore relay fallback if a peer is behind a strict NAT/firewall.
 */
export class CloudCoopClient {
  private handlers: MultiplayerClientHandlers = {};
  private status: MpConnectionStatus = 'disconnected';
  private roomCode: string | null = null;
  private sessionId: string | null = null;
  private hostSessionId: string | null = null;
  private isHost = false;
  private hostSim: HostRoomSimulation | null = null;
  private unsubs: Unsubscribe[] = [];
  private simTimer: number | null = null;
  private relayFlushTimer: number | null = null;
  private guestStateTimer: number | null = null;
  private guestInputTimer: number | null = null;
  private peers = new Map<string, PeerLink>();
  private processedSignals = new Set<string>();
  private processedInputs = new Set<string>();
  private relayEventsQueue: ServerToClientMessage[] = [];
  private guestInputQueue: ClientToServerMessage[] = [];
  private relaySeq = 0;
  private lastSeenRelaySeq = -1;
  private relayStateDocExists = false;
  private lastRoomSnapshot: MpRoomSnapshot | null = null;
  private pendingGuestState: {
    x: number;
    y: number;
    tilt: number;
    dashing: boolean;
    hp: number;
    maxHp: number;
    shield: number;
    maxShield: number;
    alive: boolean;
    score: number;
  } | null = null;
  private lastFirestorePlayerPush = 0;
  private myMeta: { name: string; shipId: ShipId; color: string; maxHp: number; maxShield: number; ready: boolean; nextWaveReady: boolean } | null = null;

  public setHandlers(handlers: MultiplayerClientHandlers): void {
    this.handlers = handlers;
  }

  public getStatus(): MpConnectionStatus {
    return this.status;
  }

  public isActive(): boolean {
    return Boolean(this.roomCode && this.sessionId);
  }

  private setStatus(next: MpConnectionStatus): void {
    if (this.status === next) return;
    this.status = next;
    this.handlers.onConnectionChange?.(next);
  }

  private requireVerifiedUser() {
    const user = auth.currentUser;
    if (!user) {
      throw new Error('Sign in with Google to create or join a Cloud Co-Op room.');
    }
    if (!user.emailVerified) {
      throw new Error('Verify your Google account email before joining Cloud Co-Op.');
    }
    return user;
  }

  private hasGuestMissingOpenChannel(): boolean {
    if (!this.hostSim) return false;
    for (const playerId of this.hostSim.players.keys()) {
      if (playerId === this.sessionId) continue;
      const peer = this.peers.get(playerId);
      if (!peer || !peer.open || !peer.dc || peer.dc.readyState !== 'open') {
        return true;
      }
    }
    return false;
  }

  private isGuestChannelOpenToHost(): boolean {
    if (!this.hostSessionId) return false;
    const peer = this.peers.get(this.hostSessionId);
    return Boolean(peer && peer.open && peer.dc && peer.dc.readyState === 'open');
  }

  public async createRoom(name: string, shipId: ShipId, maxHp: number, maxShield: number): Promise<void> {
    const user = this.requireVerifiedUser();
    this.leaveRoom();
    this.setStatus('connecting');

    const safeName = sanitizeName(name);
    const safeHp = Math.round(clampNum(maxHp, 3, 20));
    const safeShield = Math.round(clampNum(maxShield, 0, 15));
    const sessionId = crypto.randomUUID().replace(/-/g, '').slice(0, 24);

    let code = '';
    for (let attempt = 0; attempt < 8; attempt++) {
      const candidate = generateRoomCode();
      const snap = await getDoc(doc(db, 'coop_rooms', candidate));
      if (!snap.exists()) {
        code = candidate;
        break;
      }
    }
    if (!code) {
      this.setStatus('disconnected');
      throw new Error('Could not allocate a unique room code. Please try again.');
    }

    try {
      await setDoc(doc(db, 'coop_rooms', code), {
        code,
        hostUid: user.uid,
        hostSessionId: sessionId,
        phase: 'LOBBY',
        wave: 1,
        waveKills: 0,
        waveTarget: 10,
        teamScore: 0,
        playerCount: 1,
        visibility: 'public',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      this.roomCode = code;
      this.sessionId = sessionId;
      this.hostSessionId = sessionId;
      this.isHost = true;
      this.relayStateDocExists = false;
      this.relaySeq = 0;
      this.myMeta = {
        name: safeName,
        shipId,
        color: MP_COLORS[0],
        maxHp: safeHp,
        maxShield: safeShield,
        ready: true,
        nextWaveReady: false,
      };

      await setDoc(doc(db, 'coop_rooms', code, 'players', sessionId), {
        sessionId,
        ownerId: user.uid,
        name: safeName,
        shipId,
        color: MP_COLORS[0],
        maxHp: safeHp,
        maxShield: safeShield,
        ready: true,
        nextWaveReady: false,
        x: 380,
        y: 762,
        tilt: 0,
        dashing: false,
        hp: safeHp,
        shield: safeShield,
        alive: true,
        score: 0,
        visibility: 'public',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      this.hostSim = new HostRoomSimulation(code, sessionId, {
        onBroadcast: (msg, excludePlayerId) => this.hostBroadcast(msg, excludePlayerId),
        onPhaseChange: (phase, snapshot) => {
          void this.syncRoomMeta(phase, snapshot);
          void this.flushRelaySnapshot(true);
        },
      });
      this.hostSim.addOrUpdatePlayerLobby({
        id: sessionId,
        name: safeName,
        shipId,
        color: MP_COLORS[0],
        maxHp: safeHp,
        maxShield: safeShield,
        ready: true,
        nextWaveReady: false,
      });

      const welcomeSnap = this.hostSim.getSnapshot();
      this.lastRoomSnapshot = welcomeSnap;
      this.setStatus('connected');
      this.handlers.onWelcome?.(sessionId, welcomeSnap);

      this.attachHostListeners(code, sessionId);
      this.startHostLoops();
      void this.flushRelaySnapshot(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `coop_rooms/${code}`);
      this.leaveRoom();
      throw new Error(getFriendlyFirestoreMessage(err));
    }
  }

  public async joinRoom(
    rawCode: string,
    name: string,
    shipId: ShipId,
    maxHp: number,
    maxShield: number
  ): Promise<void> {
    const user = this.requireVerifiedUser();
    this.leaveRoom();
    const code = sanitizeCode(rawCode);
    if (code.length < 4) {
      throw new Error('Enter a valid 5-character room code.');
    }

    this.setStatus('connecting');
    try {
      const roomSnap = await getDoc(doc(db, 'coop_rooms', code));
      if (!roomSnap.exists()) {
        this.setStatus('disconnected');
        throw new Error(`Room "${code}" not found.`);
      }
      const roomData = roomSnap.data() as {
        hostSessionId?: string;
        phase?: MpRoomSnapshot['phase'];
        playerCount?: number;
        wave?: number;
        waveKills?: number;
        waveTarget?: number;
        teamScore?: number;
      };
      if ((roomData.playerCount ?? 0) >= MP_MAX_PLAYERS) {
        this.setStatus('disconnected');
        throw new Error('This squadron room is full (4/4 pilots).');
      }
      if (roomData.phase && roomData.phase !== 'LOBBY' && roomData.phase !== 'WAVE_SHOP') {
        this.setStatus('disconnected');
        throw new Error('Mission is already in progress. Try joining between waves.');
      }

      const sessionId = crypto.randomUUID().replace(/-/g, '').slice(0, 24);
      const safeName = sanitizeName(name);
      const safeHp = Math.round(clampNum(maxHp, 3, 20));
      const safeShield = Math.round(clampNum(maxShield, 0, 15));
      const assignedColor = MP_COLORS[(roomData.playerCount ?? 1) % MP_COLORS.length];

      this.roomCode = code;
      this.sessionId = sessionId;
      this.hostSessionId = roomData.hostSessionId ?? null;
      this.isHost = false;
      this.lastSeenRelaySeq = -1;
      this.myMeta = {
        name: safeName,
        shipId,
        color: assignedColor,
        maxHp: safeHp,
        maxShield: safeShield,
        ready: false,
        nextWaveReady: false,
      };

      await setDoc(doc(db, 'coop_rooms', code, 'players', sessionId), {
        sessionId,
        ownerId: user.uid,
        name: safeName,
        shipId,
        color: assignedColor,
        maxHp: safeHp,
        maxShield: safeShield,
        ready: false,
        nextWaveReady: false,
        x: 380,
        y: 762,
        tilt: 0,
        dashing: false,
        hp: safeHp,
        shield: safeShield,
        alive: true,
        score: 0,
        visibility: 'public',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const initialSnapshot: MpRoomSnapshot = {
        code,
        phase: roomData.phase ?? 'LOBBY',
        wave: roomData.wave ?? 1,
        waveKills: roomData.waveKills ?? 0,
        waveTarget: roomData.waveTarget ?? 10,
        teamScore: roomData.teamScore ?? 0,
        hostId: this.hostSessionId ?? '',
        bossTelegraph: null,
        players: [
          {
            id: sessionId,
            name: safeName,
            color: assignedColor,
            shipId,
            isHost: false,
            ready: false,
            nextWaveReady: false,
            x: 380,
            y: 762,
            tilt: 0,
            dashing: false,
            hp: safeHp,
            maxHp: safeHp,
            shield: safeShield,
            maxShield: safeShield,
            alive: true,
            reviveProgress: 0,
            score: 0,
            kills: 0,
            connected: true,
          },
        ],
        enemies: [],
        stations: [],
      };

      this.lastRoomSnapshot = initialSnapshot;
      this.setStatus('connected');
      this.handlers.onWelcome?.(sessionId, initialSnapshot);

      this.attachGuestListeners(code, sessionId);
      this.startGuestLoops();
      if (this.hostSessionId) {
        void this.initiateOfferToHost(code, sessionId, this.hostSessionId);
      }
    } catch (err) {
      if (err instanceof Error && (err.message.includes('not found') || err.message.includes('full') || err.message.includes('progress'))) {
        throw err;
      }
      handleFirestoreError(err, OperationType.GET, `coop_rooms/${code}`);
      this.leaveRoom();
      throw new Error(getFriendlyFirestoreMessage(err));
    }
  }

  private async syncRoomMeta(phase: MpRoomSnapshot['phase'], snapshot: MpRoomSnapshot): Promise<void> {
    if (!this.isHost || !this.roomCode || !this.sessionId) return;
    try {
      await updateDoc(doc(db, 'coop_rooms', this.roomCode), {
        hostSessionId: this.sessionId,
        phase,
        wave: Math.max(1, Math.min(999, Math.floor(snapshot.wave))),
        waveKills: Math.max(0, Math.min(10000, Math.floor(snapshot.waveKills))),
        waveTarget: Math.max(1, Math.min(10000, Math.floor(snapshot.waveTarget))),
        teamScore: Math.max(0, Math.min(100000000, Math.floor(snapshot.teamScore))),
        playerCount: Math.max(1, Math.min(4, snapshot.players.length)),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // ignore transient metadata sync errors
    }
  }

  private attachHostListeners(code: string, mySessionId: string): void {
    // 1. Watch players subcollection for joins / leaves / loadout / ready changes
    const playersQ = query(
      collection(db, 'coop_rooms', code, 'players'),
      where('visibility', '==', 'public'),
      limit(12)
    );
    this.unsubs.push(
      onSnapshot(
        playersQ,
        (snap) => {
          if (!this.hostSim) return;
          const presentIds = new Set<string>();
          let changed = false;
          for (const d of snap.docs) {
            const p = d.data() as CloudPlayerDoc;
            presentIds.add(p.sessionId);
            const isNew = this.hostSim.addOrUpdatePlayerLobby({
              id: p.sessionId,
              name: p.name,
              shipId: p.shipId,
              color: p.color,
              maxHp: p.maxHp,
              maxShield: p.maxShield,
              ready: p.ready,
              nextWaveReady: p.nextWaveReady,
              connected: true,
            });
            if (isNew) {
              changed = true;
            } else {
              // Relay fallback: keep remote player position updated if their DataChannel isn't open
              const peer = this.peers.get(p.sessionId);
              if (p.sessionId !== mySessionId && (!peer || !peer.open)) {
                this.hostSim.handlePlayerMessage(p.sessionId, {
                  type: 'player:state',
                  x: p.x,
                  y: p.y,
                  tilt: p.tilt,
                  dashing: p.dashing,
                  hp: p.hp,
                  maxHp: p.maxHp,
                  shield: p.shield,
                  maxShield: p.maxShield,
                  alive: p.alive,
                  score: p.score,
                });
              }
              if (this.hostSim.phase === 'LOBBY' || this.hostSim.phase === 'WAVE_SHOP') {
                changed = true;
              }
            }
          }
          for (const existingId of Array.from(this.hostSim.players.keys())) {
            if (existingId !== mySessionId && !presentIds.has(existingId)) {
              this.closePeer(existingId);
              this.hostSim.removePlayer(existingId);
              changed = true;
            }
          }
          if (changed) {
            const nextSnap = this.hostSim.getSnapshot();
            this.hostSim.emitState();
            void this.syncRoomMeta(nextSnap.phase, nextSnap);
            void this.flushRelaySnapshot(true);
          }
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, `coop_rooms/${code}/players`);
        }
      )
    );

    // 2. Watch WebRTC signals addressed to host
    const sigQ = query(
      collection(db, 'coop_rooms', code, 'signals'),
      where('visibility', '==', 'public'),
      limit(50)
    );
    this.unsubs.push(
      onSnapshot(
        sigQ,
        (snap) => {
          for (const change of snap.docChanges()) {
            if (change.type !== 'added') continue;
            if (this.processedSignals.has(change.doc.id)) continue;
            const s = change.doc.data() as {
              fromSession: string;
              toSession: string;
              kind: 'offer' | 'answer' | 'ice';
              payload: string;
            };
            if (s.toSession !== mySessionId || s.fromSession === mySessionId) continue;
            this.processedSignals.add(change.doc.id);
            void this.handleIncomingSignal(code, mySessionId, s.fromSession, s.kind, s.payload, change.doc.id);
          }
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, `coop_rooms/${code}/signals`);
        }
      )
    );

    // 3. Watch Guest -> Host Firestore input fallback queue
    const inputQ = query(
      collection(db, 'coop_rooms', code, 'inputs'),
      where('visibility', '==', 'public'),
      limit(40)
    );
    this.unsubs.push(
      onSnapshot(
        inputQ,
        (snap) => {
          if (!this.hostSim) return;
          for (const change of snap.docChanges()) {
            if (change.type !== 'added') continue;
            if (this.processedInputs.has(change.doc.id)) continue;
            this.processedInputs.add(change.doc.id);
            const data = change.doc.data() as { fromSession: string; payload: string };
            if (data.fromSession === mySessionId) continue;
            try {
              const msgs = JSON.parse(data.payload) as ClientToServerMessage[];
              if (Array.isArray(msgs)) {
                for (const m of msgs) {
                  this.hostSim.handlePlayerMessage(data.fromSession, m);
                }
              }
            } catch {
              // ignore malformed payload
            }
            void deleteDoc(doc(db, 'coop_rooms', code, 'inputs', change.doc.id)).catch(() => {});
          }
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, `coop_rooms/${code}/inputs`);
        }
      )
    );
  }

  private attachGuestListeners(code: string, mySessionId: string): void {
    // 1. Watch room doc (detect host close / phase changes)
    this.unsubs.push(
      onSnapshot(
        doc(db, 'coop_rooms', code),
        (snap) => {
          if (!snap.exists()) {
            this.handlers.onError?.('The host closed the squadron room.');
            this.leaveRoom();
            return;
          }
          const data = snap.data() as { hostSessionId?: string };
          if (data.hostSessionId && data.hostSessionId !== this.hostSessionId) {
            this.hostSessionId = data.hostSessionId;
          }
        },
        (err) => {
          handleFirestoreError(err, OperationType.GET, `coop_rooms/${code}`);
        }
      )
    );

    // 2. Watch WebRTC signals addressed to guest
    const sigQ = query(
      collection(db, 'coop_rooms', code, 'signals'),
      where('visibility', '==', 'public'),
      limit(50)
    );
    this.unsubs.push(
      onSnapshot(
        sigQ,
        (snap) => {
          for (const change of snap.docChanges()) {
            if (change.type !== 'added') continue;
            if (this.processedSignals.has(change.doc.id)) continue;
            const s = change.doc.data() as {
              fromSession: string;
              toSession: string;
              kind: 'offer' | 'answer' | 'ice';
              payload: string;
            };
            if (s.toSession !== mySessionId || s.fromSession === mySessionId) continue;
            this.processedSignals.add(change.doc.id);
            void this.handleIncomingSignal(code, mySessionId, s.fromSession, s.kind, s.payload, change.doc.id);
          }
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, `coop_rooms/${code}/signals`);
        }
      )
    );

    // 3. Watch Host -> Guest Firestore relay state fallback (and lobby sync)
    this.unsubs.push(
      onSnapshot(
        doc(db, 'coop_rooms', code, 'relay', 'state'),
        (snap) => {
          if (!snap.exists()) return;
          const data = snap.data() as { seq: number; payload: string };
          if (typeof data.seq !== 'number' || data.seq <= this.lastSeenRelaySeq) return;
          this.lastSeenRelaySeq = data.seq;
          try {
            const parsed = JSON.parse(data.payload) as {
              room?: MpRoomSnapshot;
              events?: ServerToClientMessage[];
            };
            if (parsed.room && !this.isGuestChannelOpenToHost()) {
              const prevPhase = this.lastRoomSnapshot?.phase;
              this.lastRoomSnapshot = parsed.room;
              if (prevPhase !== parsed.room.phase || parsed.room.phase !== 'PLAYING') {
                this.handlers.onState?.(parsed.room);
              } else {
                this.handlers.onTick?.({
                  wave: parsed.room.wave,
                  waveKills: parsed.room.waveKills,
                  waveTarget: parsed.room.waveTarget,
                  teamScore: parsed.room.teamScore,
                  bossTelegraph: parsed.room.bossTelegraph,
                  players: parsed.room.players,
                  enemies: parsed.room.enemies,
                  stations: parsed.room.stations,
                });
              }
            }
            if (Array.isArray(parsed.events) && !this.isGuestChannelOpenToHost()) {
              for (const evt of parsed.events) {
                this.dispatchServerMessage(evt);
              }
            }
          } catch {
            // ignore corrupt relay frame
          }
        },
        (err) => {
          handleFirestoreError(err, OperationType.GET, `coop_rooms/${code}/relay/state`);
        }
      )
    );
  }

  private async initiateOfferToHost(code: string, mySessionId: string, hostId: string): Promise<void> {
    const user = auth.currentUser;
    if (!user) return;
    this.closePeer(hostId);
    const pc = new RTCPeerConnection(RTC_CONFIG);
    const dc = pc.createDataChannel('coop', { ordered: false, maxRetransmits: 0 });
    const link: PeerLink = { pc, dc, open: false };
    this.peers.set(hostId, link);

    dc.onopen = () => {
      link.open = true;
      // Flush any queued guest actions directly over the open DataChannel
      while (this.guestInputQueue.length > 0 && dc.readyState === 'open') {
        const msg = this.guestInputQueue.shift();
        if (msg) dc.send(JSON.stringify(msg));
      }
    };
    dc.onclose = () => {
      link.open = false;
    };
    dc.onmessage = (evt) => {
      if (typeof evt.data !== 'string') return;
      try {
        const msg = JSON.parse(evt.data) as ServerToClientMessage;
        this.dispatchServerMessage(msg);
      } catch {
        // ignore invalid message
      }
    };

    pc.onicecandidate = (evt) => {
      if (!evt.candidate) return;
      void addDoc(collection(db, 'coop_rooms', code, 'signals'), {
        fromSession: mySessionId,
        toSession: hostId,
        ownerId: user.uid,
        kind: 'ice',
        payload: JSON.stringify(evt.candidate.toJSON()),
        visibility: 'public',
        createdAt: serverTimestamp(),
      }).catch(() => {});
    };

    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await addDoc(collection(db, 'coop_rooms', code, 'signals'), {
        fromSession: mySessionId,
        toSession: hostId,
        ownerId: user.uid,
        kind: 'offer',
        payload: JSON.stringify(offer),
        visibility: 'public',
        createdAt: serverTimestamp(),
      });
    } catch {
      // Relay fallback remains active automatically if WebRTC negotiation fails
    }
  }

  private async handleIncomingSignal(
    code: string,
    mySessionId: string,
    fromSession: string,
    kind: 'offer' | 'answer' | 'ice',
    payload: string,
    signalDocId: string
  ): Promise<void> {
    const user = auth.currentUser;
    if (!user) return;
    try {
      if (kind === 'offer' && this.isHost) {
        this.closePeer(fromSession);
        const pc = new RTCPeerConnection(RTC_CONFIG);
        const link: PeerLink = { pc, dc: null, open: false };
        this.peers.set(fromSession, link);

        pc.ondatachannel = (evt) => {
          const dc = evt.channel;
          link.dc = dc;
          dc.onopen = () => {
            link.open = true;
            if (this.hostSim) {
              dc.send(JSON.stringify({ type: 'room:state', room: this.hostSim.getSnapshot() }));
            }
          };
          dc.onclose = () => {
            link.open = false;
          };
          dc.onmessage = (msgEvt) => {
            if (typeof msgEvt.data !== 'string' || !this.hostSim) return;
            try {
              const msg = JSON.parse(msgEvt.data) as ClientToServerMessage;
              this.hostSim.handlePlayerMessage(fromSession, msg);
            } catch {
              // ignore malformed guest frame
            }
          };
        };

        pc.onicecandidate = (evt) => {
          if (!evt.candidate) return;
          void addDoc(collection(db, 'coop_rooms', code, 'signals'), {
            fromSession: mySessionId,
            toSession: fromSession,
            ownerId: user.uid,
            kind: 'ice',
            payload: JSON.stringify(evt.candidate.toJSON()),
            visibility: 'public',
            createdAt: serverTimestamp(),
          }).catch(() => {});
        };

        const offerDesc = JSON.parse(payload) as RTCSessionDescriptionInit;
        await pc.setRemoteDescription(offerDesc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await addDoc(collection(db, 'coop_rooms', code, 'signals'), {
          fromSession: mySessionId,
          toSession: fromSession,
          ownerId: user.uid,
          kind: 'answer',
          payload: JSON.stringify(answer),
          visibility: 'public',
          createdAt: serverTimestamp(),
        });
      } else if (kind === 'answer' && !this.isHost) {
        const link = this.peers.get(fromSession);
        if (link) {
          const answerDesc = JSON.parse(payload) as RTCSessionDescriptionInit;
          await link.pc.setRemoteDescription(answerDesc);
        }
      } else if (kind === 'ice') {
        const link = this.peers.get(fromSession);
        if (link) {
          const candidate = JSON.parse(payload) as RTCIceCandidateInit;
          await link.pc.addIceCandidate(candidate);
        }
      }
    } catch {
      // Relay fallback keeps gameplay functional
    } finally {
      if (this.isHost) {
        void deleteDoc(doc(db, 'coop_rooms', code, 'signals', signalDocId)).catch(() => {});
      }
    }
  }

  private closePeer(peerId: string): void {
    const link = this.peers.get(peerId);
    if (!link) return;
    try {
      link.dc?.close();
      link.pc.close();
    } catch {
      // ignore close errors
    }
    this.peers.delete(peerId);
  }

  private startHostLoops(): void {
    this.stopLoops();
    this.simTimer = window.setInterval(() => {
      if (this.hostSim && this.hostSim.phase === 'PLAYING') {
        this.hostSim.step(true);
      }
    }, 50);

    // Flush Firestore relay snapshot periodically ONLY when a guest doesn't have an open WebRTC channel
    this.relayFlushTimer = window.setInterval(() => {
      if (!this.hostSim) return;
      const needsRelay =
        this.hostSim.phase === 'PLAYING'
          ? this.hasGuestMissingOpenChannel()
          : this.relayEventsQueue.length > 0;
      if (needsRelay) {
        void this.flushRelaySnapshot(false);
      }
    }, 180);
  }

  private startGuestLoops(): void {
    this.stopLoops();
    this.guestStateTimer = window.setInterval(() => {
      if (!this.pendingGuestState || !this.roomCode || !this.sessionId) return;
      if (this.isGuestChannelOpenToHost()) return;
      const now = Date.now();
      if (now - this.lastFirestorePlayerPush < 160) return;
      this.lastFirestorePlayerPush = now;
      const st = this.pendingGuestState;
      this.pendingGuestState = null;
      void updateDoc(doc(db, 'coop_rooms', this.roomCode, 'players', this.sessionId), {
        x: clampNum(st.x, -100, 900),
        y: clampNum(st.y, -100, 1000),
        tilt: clampNum(st.tilt, -2, 2),
        dashing: Boolean(st.dashing),
        hp: Math.round(clampNum(st.hp, 0, 20)),
        shield: Math.round(clampNum(st.shield, 0, 15)),
        alive: Boolean(st.alive),
        score: Math.round(clampNum(st.score, 0, 100000000)),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }, 180);

    this.guestInputTimer = window.setInterval(() => {
      if (this.guestInputQueue.length === 0 || !this.roomCode || !this.sessionId) return;
      if (this.isGuestChannelOpenToHost()) return;
      const user = auth.currentUser;
      if (!user) return;
      const batch = this.guestInputQueue.splice(0, 12);
      const serialized = JSON.stringify(batch);
      if (serialized.length > 7800) return;
      void addDoc(collection(db, 'coop_rooms', this.roomCode, 'inputs'), {
        ownerId: user.uid,
        fromSession: this.sessionId,
        payload: serialized,
        visibility: 'public',
        createdAt: serverTimestamp(),
      }).catch(() => {});
    }, 180);
  }

  private stopLoops(): void {
    if (this.simTimer !== null) {
      window.clearInterval(this.simTimer);
      this.simTimer = null;
    }
    if (this.relayFlushTimer !== null) {
      window.clearInterval(this.relayFlushTimer);
      this.relayFlushTimer = null;
    }
    if (this.guestStateTimer !== null) {
      window.clearInterval(this.guestStateTimer);
      this.guestStateTimer = null;
    }
    if (this.guestInputTimer !== null) {
      window.clearInterval(this.guestInputTimer);
      this.guestInputTimer = null;
    }
  }

  private async flushRelaySnapshot(force: boolean): Promise<void> {
    if (!this.isHost || !this.hostSim || !this.roomCode) return;
    const user = auth.currentUser;
    if (!user) return;
    if (!force && !this.hasGuestMissingOpenChannel() && this.relayEventsQueue.length === 0) return;

    const events = this.relayEventsQueue.splice(0, 30);
    const snapshot = this.hostSim.getSnapshot();
    const payload = JSON.stringify({ room: snapshot, events });
    if (payload.length > 59000) return;

    this.relaySeq += 1;
    const ref = doc(db, 'coop_rooms', this.roomCode, 'relay', 'state');
    try {
      if (this.relayStateDocExists) {
        await updateDoc(ref, {
          seq: this.relaySeq,
          payload,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          hostUid: user.uid,
          seq: this.relaySeq,
          payload,
          visibility: 'public',
          updatedAt: serverTimestamp(),
        });
        this.relayStateDocExists = true;
      }
    } catch {
      // ignore transient relay errors
    }
  }

  private hostBroadcast(msg: ServerToClientMessage, excludePlayerId?: string): void {
    // Deliver locally to the host client immediately
    if (this.sessionId && excludePlayerId !== this.sessionId) {
      this.dispatchServerMessage(msg);
    }

    // Deliver to guests with open WebRTC DataChannels
    const encoded = JSON.stringify(msg);
    for (const [peerId, link] of this.peers.entries()) {
      if (excludePlayerId && peerId === excludePlayerId) continue;
      if (link.open && link.dc && link.dc.readyState === 'open') {
        try {
          link.dc.send(encoded);
        } catch {
          link.open = false;
        }
      }
    }

    // Buffer non-tick discrete events for any guest relying on Firestore relay fallback
    if (msg.type !== 'room:tick' && this.hasGuestMissingOpenChannel()) {
      if (this.relayEventsQueue.length < 40) {
        this.relayEventsQueue.push(msg);
      }
      if (msg.type === 'room:state' || msg.type === 'room:banner') {
        void this.flushRelaySnapshot(true);
      }
    }
  }

  private dispatchServerMessage(msg: ServerToClientMessage): void {
    switch (msg.type) {
      case 'room:welcome':
        this.handlers.onWelcome?.(msg.playerId, msg.room);
        break;
      case 'room:state':
        this.lastRoomSnapshot = msg.room;
        this.handlers.onState?.(msg.room);
        break;
      case 'room:tick':
        this.handlers.onTick?.(msg.payload);
        break;
      case 'room:error':
        this.handlers.onError?.(msg.message);
        break;
      case 'room:banner':
        this.handlers.onBanner?.(msg.title, msg.subtitle, msg.color);
        break;
      case 'room:enemy_bullets':
        this.handlers.onEnemyBullets?.(msg.bullets);
        break;
      case 'room:boss_beams':
        this.handlers.onBossBeams?.(msg.beams);
        break;
      case 'room:special_hazards':
        this.handlers.onSpecialHazards?.(msg.hazards);
        break;
      case 'room:enemy_destroyed':
        this.handlers.onEnemyDestroyed?.(msg);
        break;
      case 'room:special_fx':
        this.handlers.onSpecialFx?.(msg);
        break;
      case 'room:revived':
        this.handlers.onRevived?.(msg);
        break;
      case 'player:shots':
        this.handlers.onRemoteShots?.(msg.playerId, msg.shots);
        break;
      case 'pong':
        break;
    }
  }

  private sendToHost(msg: ClientToServerMessage): void {
    if (!this.sessionId) return;
    if (this.isHost && this.hostSim) {
      this.hostSim.handlePlayerMessage(this.sessionId, msg);
      return;
    }
    if (this.hostSessionId) {
      const link = this.peers.get(this.hostSessionId);
      if (link && link.open && link.dc && link.dc.readyState === 'open') {
        try {
          link.dc.send(JSON.stringify(msg));
          return;
        } catch {
          link.open = false;
        }
      }
    }
    if (msg.type === 'player:state') {
      this.pendingGuestState = {
        x: msg.x,
        y: msg.y,
        tilt: msg.tilt,
        dashing: msg.dashing,
        hp: msg.hp,
        maxHp: msg.maxHp,
        shield: msg.shield,
        maxShield: msg.maxShield,
        alive: msg.alive,
        score: msg.score,
      };
      return;
    }
    if (this.guestInputQueue.length < 30) {
      this.guestInputQueue.push(msg);
    }
  }

  public updateLoadout(shipId: ShipId, maxHp: number, maxShield: number, name?: string): void {
    if (!this.roomCode || !this.sessionId || !this.myMeta) return;
    const safeName = name !== undefined ? sanitizeName(name) : this.myMeta.name;
    this.myMeta = { ...this.myMeta, name: safeName, shipId, maxHp, maxShield };
    void updateDoc(doc(db, 'coop_rooms', this.roomCode, 'players', this.sessionId), {
      name: safeName,
      shipId,
      maxHp: Math.round(clampNum(maxHp, 3, 20)),
      maxShield: Math.round(clampNum(maxShield, 0, 15)),
      updatedAt: serverTimestamp(),
    }).catch(() => {});
    this.sendToHost({ type: 'room:update_loadout', name: safeName, shipId, maxHp, maxShield });
  }

  public toggleReady(ready: boolean): void {
    if (!this.roomCode || !this.sessionId || !this.myMeta) return;
    this.myMeta.ready = Boolean(ready);
    void updateDoc(doc(db, 'coop_rooms', this.roomCode, 'players', this.sessionId), {
      ready: Boolean(ready),
      updatedAt: serverTimestamp(),
    }).catch(() => {});
    this.sendToHost({ type: 'room:toggle_ready', ready });
  }

  public startMatch(): void {
    this.sendToHost({ type: 'room:start' });
  }

  public setNextWaveReady(ready: boolean): void {
    if (!this.roomCode || !this.sessionId || !this.myMeta) return;
    this.myMeta.nextWaveReady = Boolean(ready);
    void updateDoc(doc(db, 'coop_rooms', this.roomCode, 'players', this.sessionId), {
      nextWaveReady: Boolean(ready),
      updatedAt: serverTimestamp(),
    }).catch(() => {});
    this.sendToHost({ type: 'room:next_wave_ready', ready });
  }

  public forceNextWave(): void {
    this.sendToHost({ type: 'room:force_next_wave' });
  }

  public rematch(): void {
    this.sendToHost({ type: 'room:rematch' });
  }

  public sendPlayerState(state: {
    x: number;
    y: number;
    tilt: number;
    dashing: boolean;
    hp: number;
    maxHp: number;
    shield: number;
    maxShield: number;
    alive: boolean;
    score: number;
  }): void {
    this.sendToHost({ type: 'player:state', ...state });
  }

  public sendPlayerFire(shots: MpPlayerShot[]): void {
    if (shots.length === 0) return;
    this.sendToHost({ type: 'player:fire', shots: shots.slice(0, 12) });
  }

  public sendPlayerSpecial(
    specialId: PlayerSpecialId,
    name: string,
    color: string,
    x: number,
    y: number
  ): void {
    this.sendToHost({ type: 'player:special', specialId, name, color, x, y });
  }

  public sendRevivePulse(targetId: string, delta: number): void {
    this.sendToHost({ type: 'player:revive_pulse', targetId, delta });
  }

  public sendEnemyHit(enemyId: number, damage: number): void {
    this.sendToHost({ type: 'enemy:hit', enemyId, damage });
  }

  public leaveRoom(): void {
    const code = this.roomCode;
    const sessionId = this.sessionId;
    const wasHost = this.isHost;

    this.stopLoops();
    for (const unsub of this.unsubs) {
      try {
        unsub();
      } catch {
        // ignore unsubscribe errors
      }
    }
    this.unsubs = [];
    for (const peerId of Array.from(this.peers.keys())) {
      this.closePeer(peerId);
    }
    this.peers.clear();
    this.processedSignals.clear();
    this.processedInputs.clear();
    this.relayEventsQueue = [];
    this.guestInputQueue = [];
    this.pendingGuestState = null;
    this.hostSim = null;
    this.roomCode = null;
    this.sessionId = null;
    this.hostSessionId = null;
    this.isHost = false;
    this.relayStateDocExists = false;
    this.lastRoomSnapshot = null;
    this.myMeta = null;

    if (code && sessionId && auth.currentUser) {
      void deleteDoc(doc(db, 'coop_rooms', code, 'players', sessionId)).catch(() => {});
      if (wasHost) {
        void deleteDoc(doc(db, 'coop_rooms', code, 'relay', 'state')).catch(() => {});
        void deleteDoc(doc(db, 'coop_rooms', code)).catch(() => {});
      }
    }

    this.setStatus('disconnected');
  }
}
