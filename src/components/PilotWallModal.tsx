import { useCallback, useEffect, useMemo, useState } from 'react';
import { signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import {
  Cloud,
  CloudDownload,
  CloudUpload,
  LogIn,
  LogOut,
  MessageSquare,
  Pencil,
  RefreshCw,
  Send,
  Trash2,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import {
  auth,
  db,
  getFriendlyFirestoreMessage,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import { soundEngine } from '../game/audio';
import { SHIP_SPECS } from '../game/ships';
import type { PilotProfile, RunSummary } from '../game/types';
import {
  clampInt,
  formatRelativeTime,
  sanitizeShipId,
  sanitizeUpgrades,
  sanitizeWallCallsign,
  sanitizeWallMessage,
  sanitizeWallRoomCode,
  WALL_LIMITS,
  type PilotScoreDoc,
  type PrivatePilotProfileDoc,
  type WallPostDoc,
} from '../game/wallTypes';
import { ShipPreviewSvg } from './ShipPreviewSvg';

type WallTab = 'leaderboard' | 'wall' | 'cloud';

interface PilotWallModalProps {
  open: boolean;
  authReady: boolean;
  user: User | null;
  profile: PilotProfile;
  callsign: string;
  activeRoomCode: string | null;
  lastRunSummary: RunSummary | null;
  initialTab?: WallTab;
  onClose: () => void;
  onChangeCallsign: (next: string) => void;
  onJoinRoomFromWall: (roomCode: string) => void;
  onRestoreCloudProfile: (cloud: {
    callsign: string;
    selectedShip: PilotProfile['selectedShip'];
    highScore: number;
    bestWave: number;
    bankedScore: number;
    totalKills: number;
    runsPlayed: number;
    upgrades: PilotProfile['upgrades'];
  }) => void;
}

export function PilotWallModal({
  open,
  authReady,
  user,
  profile,
  callsign,
  activeRoomCode,
  lastRunSummary,
  initialTab = 'leaderboard',
  onClose,
  onChangeCallsign,
  onJoinRoomFromWall,
  onRestoreCloudProfile,
}: PilotWallModalProps) {
  const [tab, setTab] = useState<WallTab>(initialTab);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  // Leaderboard state
  const [scores, setScores] = useState<PilotScoreDoc[]>([]);
  const [loadingScores, setLoadingScores] = useState(false);

  // Message Wall state
  const [posts, setPosts] = useState<WallPostDoc[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [messageDraft, setMessageDraft] = useState('');
  const [roomCodeDraft, setRoomCodeDraft] = useState('');
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [editRoomDraft, setEditRoomDraft] = useState('');

  // Cloud Save state
  const [cloudProfile, setCloudProfile] = useState<PrivatePilotProfileDoc | null>(null);
  const [loadingCloud, setLoadingCloud] = useState(false);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setErrorMsg(null);
      setNoticeMsg(null);
      if (activeRoomCode) {
        setRoomCodeDraft(sanitizeWallRoomCode(activeRoomCode));
      }
    }
  }, [open, initialTab, activeRoomCode]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const effectiveCallsign = useMemo(() => {
    const fallback = user?.displayName?.split(' ')[0] || 'Commander';
    return sanitizeWallCallsign(callsign || fallback, sanitizeWallCallsign(fallback));
  }, [callsign, user]);

  const showNotice = useCallback((msg: string) => {
    setErrorMsg(null);
    setNoticeMsg(msg);
  }, []);

  const fetchLeaderboard = useCallback(async () => {
    if (!authReady || !user) return;
    setLoadingScores(true);
    setErrorMsg(null);
    try {
      const q = query(
        collection(db, 'pilot_scores'),
        where('visibility', '==', 'public'),
        limit(WALL_LIMITS.maxQueryLimit)
      );
      const snap = await getDocs(q);
      const rows: PilotScoreDoc[] = snap.docs.map((d) => {
        const data = d.data() as Partial<PilotScoreDoc>;
        return {
          ownerId: typeof data.ownerId === 'string' ? data.ownerId : d.id,
          callsign: sanitizeWallCallsign(String(data.callsign ?? 'Pilot'), 'Pilot'),
          shipId: sanitizeShipId(data.shipId),
          score: clampInt(data.score, 0, WALL_LIMITS.maxScore),
          wave: clampInt(data.wave, WALL_LIMITS.minWave, WALL_LIMITS.maxWave),
          kills: clampInt(data.kills, 0, WALL_LIMITS.maxKills),
          bossesDefeated: clampInt(data.bossesDefeated, 0, WALL_LIMITS.maxBossesDefeated),
          visibility: 'public',
          createdAt: (data.createdAt as Timestamp | null) ?? null,
          updatedAt: (data.updatedAt as Timestamp | null) ?? null,
        };
      });
      rows.sort((a, b) => b.score - a.score || b.wave - a.wave || b.kills - a.kills);
      setScores(rows);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'pilot_scores');
      setErrorMsg(getFriendlyFirestoreMessage(err));
    } finally {
      setLoadingScores(false);
    }
  }, [authReady, user]);

  const fetchCloudProfile = useCallback(async () => {
    if (!authReady || !user) return;
    setLoadingCloud(true);
    setErrorMsg(null);
    const path = `users/${user.uid}/private/profile`;
    try {
      const snap = await getDoc(doc(db, 'users', user.uid, 'private', 'profile'));
      if (!snap.exists()) {
        setCloudProfile(null);
      } else {
        const data = snap.data() as Partial<PrivatePilotProfileDoc>;
        setCloudProfile({
          ownerId: user.uid,
          callsign: sanitizeWallCallsign(String(data.callsign ?? effectiveCallsign)),
          selectedShip: sanitizeShipId(data.selectedShip),
          highScore: clampInt(data.highScore, 0, WALL_LIMITS.maxScore),
          bestWave: clampInt(data.bestWave, WALL_LIMITS.minWave, WALL_LIMITS.maxWave),
          bankedScore: clampInt(data.bankedScore, 0, WALL_LIMITS.maxScore),
          totalKills: clampInt(data.totalKills, 0, WALL_LIMITS.maxTotalKills),
          runsPlayed: clampInt(data.runsPlayed, 0, WALL_LIMITS.maxRunsPlayed),
          upgrades: sanitizeUpgrades(data.upgrades),
          createdAt: (data.createdAt as Timestamp | null) ?? null,
          updatedAt: (data.updatedAt as Timestamp | null) ?? null,
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, path);
      setErrorMsg(getFriendlyFirestoreMessage(err));
    } finally {
      setLoadingCloud(false);
    }
  }, [authReady, user, effectiveCallsign]);

  // Load Leaderboard and Cloud Save when modal opens for a signed-in user
  useEffect(() => {
    if (!open || !authReady || !user) return;
    if (tab === 'leaderboard') {
      void fetchLeaderboard();
    } else if (tab === 'cloud') {
      void fetchCloudProfile();
    }
  }, [open, authReady, user, tab, fetchLeaderboard, fetchCloudProfile]);

  // Real-time Pilot Wall feed (bounded query, active only while Wall tab is open)
  useEffect(() => {
    if (!open || !authReady || !user || tab !== 'wall') return;
    setLoadingPosts(true);
    const q = query(
      collection(db, 'wall_posts'),
      where('visibility', '==', 'public'),
      limit(WALL_LIMITS.maxQueryLimit)
    );
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list: WallPostDoc[] = snap.docs.map((d) => {
          const data = d.data() as Partial<WallPostDoc>;
          return {
            id: d.id,
            authorId: typeof data.authorId === 'string' ? data.authorId : '',
            authorName: sanitizeWallCallsign(String(data.authorName ?? 'Pilot'), 'Pilot'),
            shipId: sanitizeShipId(data.shipId),
            message: sanitizeWallMessage(String(data.message ?? '')),
            bestScore: clampInt(data.bestScore, 0, WALL_LIMITS.maxScore),
            bestWave: clampInt(data.bestWave, WALL_LIMITS.minWave, WALL_LIMITS.maxWave),
            roomCode: sanitizeWallRoomCode(String(data.roomCode ?? '')),
            visibility: 'public',
            createdAt: (data.createdAt as Timestamp | null) ?? null,
            updatedAt: (data.updatedAt as Timestamp | null) ?? null,
          };
        });
        list.sort((a, b) => {
          const ta = a.createdAt && typeof a.createdAt.toMillis === 'function' ? a.createdAt.toMillis() : Date.now();
          const tb = b.createdAt && typeof b.createdAt.toMillis === 'function' ? b.createdAt.toMillis() : Date.now();
          return tb - ta;
        });
        setPosts(list);
        setLoadingPosts(false);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'wall_posts');
        setErrorMsg(getFriendlyFirestoreMessage(err));
        setLoadingPosts(false);
      }
    );
    return unsubscribe;
  }, [open, authReady, user, tab]);

  const handleSignIn = async () => {
    soundEngine.unlock();
    soundEngine.uiClick();
    setBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await signInWithPopup(auth, googleProvider);
      showNotice('Signed in to the Galaxy Overdrive Pilot Wall.');
    } catch (err) {
      setErrorMsg(getFriendlyFirestoreMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    soundEngine.uiClick();
    setBusy(true);
    setErrorMsg(null);
    try {
      await signOut(auth);
      setScores([]);
      setPosts([]);
      setCloudProfile(null);
      setNoticeMsg(null);
    } catch (err) {
      setErrorMsg(getFriendlyFirestoreMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePublishScore = async () => {
    if (!user) return;
    if (!user.emailVerified) {
      setErrorMsg('Please verify your Google account email before publishing to the leaderboard.');
      return;
    }
    soundEngine.unlock();
    soundEngine.uiClick();
    setBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);

    const ref = doc(db, 'pilot_scores', user.uid);
    const path = `pilot_scores/${user.uid}`;
    const candidateScore = clampInt(
      Math.max(profile.highScore, lastRunSummary?.totalScoreEarned ?? 0),
      0,
      WALL_LIMITS.maxScore
    );
    const candidateWave = clampInt(
      Math.max(profile.bestWave, lastRunSummary?.waveReached ?? 1),
      WALL_LIMITS.minWave,
      WALL_LIMITS.maxWave
    );
    const candidateKills = clampInt(
      Math.max(profile.totalKills, lastRunSummary?.enemiesDestroyed ?? 0),
      0,
      WALL_LIMITS.maxKills
    );
    const candidateBosses = clampInt(
      lastRunSummary?.bossesDefeated ?? 0,
      0,
      WALL_LIMITS.maxBossesDefeated
    );
    const shipId = sanitizeShipId(lastRunSummary?.shipUsed ?? profile.selectedShip);

    try {
      const existingSnap = await getDoc(ref);
      if (existingSnap.exists()) {
        const prev = existingSnap.data() as Partial<PilotScoreDoc>;
        await updateDoc(ref, {
          callsign: effectiveCallsign,
          shipId,
          score: Math.max(clampInt(prev.score, 0, WALL_LIMITS.maxScore), candidateScore),
          wave: Math.max(clampInt(prev.wave, WALL_LIMITS.minWave, WALL_LIMITS.maxWave), candidateWave),
          kills: Math.max(clampInt(prev.kills, 0, WALL_LIMITS.maxKills), candidateKills),
          bossesDefeated: Math.max(
            clampInt(prev.bossesDefeated, 0, WALL_LIMITS.maxBossesDefeated),
            candidateBosses
          ),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          ownerId: user.uid,
          callsign: effectiveCallsign,
          shipId,
          score: candidateScore,
          wave: candidateWave,
          kills: candidateKills,
          bossesDefeated: candidateBosses,
          visibility: 'public',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      soundEngine.purchase();
      showNotice('Personal best posted to the Global Hall of Fame.');
      await fetchLeaderboard();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
      setErrorMsg(getFriendlyFirestoreMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteMyScore = async () => {
    if (!user) return;
    soundEngine.uiClick();
    setBusy(true);
    setErrorMsg(null);
    const path = `pilot_scores/${user.uid}`;
    try {
      await deleteDoc(doc(db, 'pilot_scores', user.uid));
      showNotice('Removed your entry from the Hall of Fame.');
      await fetchLeaderboard();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
      setErrorMsg(getFriendlyFirestoreMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!user.emailVerified) {
      setErrorMsg('Please verify your Google account email before posting messages.');
      return;
    }
    const cleanMessage = sanitizeWallMessage(messageDraft);
    const cleanRoom = sanitizeWallRoomCode(roomCodeDraft);
    if (!cleanMessage) {
      setErrorMsg('Enter a short message before posting to the wall.');
      return;
    }
    soundEngine.unlock();
    soundEngine.uiClick();
    setBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);

    try {
      await addDoc(collection(db, 'wall_posts'), {
        authorId: user.uid,
        authorName: effectiveCallsign,
        shipId: sanitizeShipId(profile.selectedShip),
        message: cleanMessage,
        bestScore: clampInt(profile.highScore, 0, WALL_LIMITS.maxScore),
        bestWave: clampInt(profile.bestWave, WALL_LIMITS.minWave, WALL_LIMITS.maxWave),
        roomCode: cleanRoom,
        visibility: 'public',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setMessageDraft('');
      if (!activeRoomCode) {
        setRoomCodeDraft('');
      }
      showNotice('Message posted to the Pilot Wall.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'wall_posts');
      setErrorMsg(getFriendlyFirestoreMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleStartEdit = (post: WallPostDoc) => {
    soundEngine.uiClick();
    setEditingPostId(post.id);
    setEditDraft(post.message);
    setEditRoomDraft(post.roomCode);
    setErrorMsg(null);
  };

  const handleSaveEdit = async (postId: string) => {
    if (!user) return;
    const cleanMessage = sanitizeWallMessage(editDraft);
    const cleanRoom = sanitizeWallRoomCode(editRoomDraft);
    if (!cleanMessage) {
      setErrorMsg('Message cannot be empty.');
      return;
    }
    soundEngine.uiClick();
    setBusy(true);
    setErrorMsg(null);
    const path = `wall_posts/${postId}`;
    try {
      await updateDoc(doc(db, 'wall_posts', postId), {
        authorName: effectiveCallsign,
        shipId: sanitizeShipId(profile.selectedShip),
        message: cleanMessage,
        bestScore: clampInt(profile.highScore, 0, WALL_LIMITS.maxScore),
        bestWave: clampInt(profile.bestWave, WALL_LIMITS.minWave, WALL_LIMITS.maxWave),
        roomCode: cleanRoom,
        updatedAt: serverTimestamp(),
      });
      setEditingPostId(null);
      showNotice('Wall message updated.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
      setErrorMsg(getFriendlyFirestoreMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePost = async (postId: string) => {
    if (!user) return;
    soundEngine.uiClick();
    setBusy(true);
    setErrorMsg(null);
    const path = `wall_posts/${postId}`;
    try {
      await deleteDoc(doc(db, 'wall_posts', postId));
      showNotice('Wall message deleted.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
      setErrorMsg(getFriendlyFirestoreMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleUploadCloudSave = async () => {
    if (!user) return;
    if (!user.emailVerified) {
      setErrorMsg('Please verify your Google account email before saving to the cloud.');
      return;
    }
    soundEngine.unlock();
    soundEngine.uiClick();
    setBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);

    const ref = doc(db, 'users', user.uid, 'private', 'profile');
    const path = `users/${user.uid}/private/profile`;

    try {
      const existingSnap = await getDoc(ref);
      const localUpgrades = sanitizeUpgrades(profile.upgrades);
      if (existingSnap.exists()) {
        const prev = existingSnap.data() as Partial<PrivatePilotProfileDoc>;
        const prevUpgrades = sanitizeUpgrades(prev.upgrades);
        await updateDoc(ref, {
          callsign: effectiveCallsign,
          selectedShip: sanitizeShipId(profile.selectedShip),
          highScore: Math.max(
            clampInt(prev.highScore, 0, WALL_LIMITS.maxScore),
            clampInt(profile.highScore, 0, WALL_LIMITS.maxScore)
          ),
          bestWave: Math.max(
            clampInt(prev.bestWave, WALL_LIMITS.minWave, WALL_LIMITS.maxWave),
            clampInt(profile.bestWave, WALL_LIMITS.minWave, WALL_LIMITS.maxWave)
          ),
          bankedScore: Math.max(
            clampInt(prev.bankedScore, 0, WALL_LIMITS.maxScore),
            clampInt(profile.bankedScore, 0, WALL_LIMITS.maxScore)
          ),
          totalKills: Math.max(
            clampInt(prev.totalKills, 0, WALL_LIMITS.maxTotalKills),
            clampInt(profile.totalKills, 0, WALL_LIMITS.maxTotalKills)
          ),
          runsPlayed: Math.max(
            clampInt(prev.runsPlayed, 0, WALL_LIMITS.maxRunsPlayed),
            clampInt(profile.runsPlayed, 0, WALL_LIMITS.maxRunsPlayed)
          ),
          upgrades: {
            weapon: Math.max(prevUpgrades.weapon, localUpgrades.weapon),
            speed: Math.max(prevUpgrades.speed, localUpgrades.speed),
            hull: Math.max(prevUpgrades.hull, localUpgrades.hull),
            shield: Math.max(prevUpgrades.shield, localUpgrades.shield),
            dash: Math.max(prevUpgrades.dash, localUpgrades.dash),
          },
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          ownerId: user.uid,
          callsign: effectiveCallsign,
          selectedShip: sanitizeShipId(profile.selectedShip),
          highScore: clampInt(profile.highScore, 0, WALL_LIMITS.maxScore),
          bestWave: clampInt(profile.bestWave, WALL_LIMITS.minWave, WALL_LIMITS.maxWave),
          bankedScore: clampInt(profile.bankedScore, 0, WALL_LIMITS.maxScore),
          totalKills: clampInt(profile.totalKills, 0, WALL_LIMITS.maxTotalKills),
          runsPlayed: clampInt(profile.runsPlayed, 0, WALL_LIMITS.maxRunsPlayed),
          upgrades: localUpgrades,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      soundEngine.purchase();
      showNotice('Flight progress backed up privately to your account.');
      await fetchCloudProfile();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
      setErrorMsg(getFriendlyFirestoreMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreFromCloud = () => {
    if (!cloudProfile) return;
    soundEngine.unlock();
    soundEngine.purchase();
    onRestoreCloudProfile({
      callsign: cloudProfile.callsign,
      selectedShip: cloudProfile.selectedShip,
      highScore: cloudProfile.highScore,
      bestWave: cloudProfile.bestWave,
      bankedScore: cloudProfile.bankedScore,
      totalKills: cloudProfile.totalKills,
      runsPlayed: cloudProfile.runsPlayed,
      upgrades: cloudProfile.upgrades,
    });
    showNotice('Restored your cloud backup to this device.');
  };

  if (!open) return null;

  const myScoreEntry = user ? scores.find((s) => s.ownerId === user.uid) ?? null : null;
  const totalLocalUpgrades =
    profile.upgrades.weapon +
    profile.upgrades.speed +
    profile.upgrades.hull +
    profile.upgrades.shield +
    profile.upgrades.dash;
  const totalCloudUpgrades = cloudProfile
    ? cloudProfile.upgrades.weapon +
      cloudProfile.upgrades.speed +
      cloudProfile.upgrades.hull +
      cloudProfile.upgrades.shield +
      cloudProfile.upgrades.dash
    : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#050811]/88 backdrop-blur-sm p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pilot-wall-title"
    >
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col bg-[#0D1321] border border-slate-800 rounded-xl overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="shrink-0 px-5 sm:px-6 py-4 bg-[#0A101D] border-b border-slate-800 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2
              id="pilot-wall-title"
              className="text-2xl sm:text-3xl font-extrabold text-slate-50 leading-none"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              PILOT WALL
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Global Hall of Fame, Squadron Message Wall & Private Cloud Save
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {user && (
              <button
                type="button"
                onClick={handleSignOut}
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#121A2C] hover:bg-[#19243D] border border-slate-700/80 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <LogOut className="w-3.5 h-3.5 text-slate-400" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Pilot Wall"
              className="p-2 rounded-md bg-[#121A2C] hover:bg-[#19243D] border border-slate-700/80 text-slate-300 hover:text-slate-100 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Auth Gate or Connected Content */}
        {!authReady ? (
          <div className="p-10 text-center text-sm text-slate-400">Connecting to Pilot Wall...</div>
        ) : !user ? (
          <div className="p-6 sm:p-10 flex flex-col items-center text-center max-w-lg mx-auto my-auto space-y-5">
            <div className="w-14 h-14 rounded-xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-center">
              <Trophy className="w-7 h-7 text-amber-400" />
            </div>
            <div className="space-y-2">
              <h3
                className="text-2xl font-bold text-slate-50"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Join the Squadron Wall
              </h3>
              <p className="text-sm text-slate-300 leading-relaxed">
                Sign in with Google to publish your high scores on the global leaderboard, post
                squadron messages and Co-Op room invites, and back up your ship upgrades privately.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 w-full text-left text-xs">
              <div className="p-3 rounded-lg bg-[#0A101D] border border-slate-800 space-y-1">
                <Trophy className="w-4 h-4 text-amber-400" />
                <div className="font-semibold text-slate-100">Hall of Fame</div>
                <div className="text-slate-400">Compare top scores and waves with verified pilots.</div>
              </div>
              <div className="p-3 rounded-lg bg-[#0A101D] border border-slate-800 space-y-1">
                <MessageSquare className="w-4 h-4 text-sky-400" />
                <div className="font-semibold text-slate-100">Squadron Wall</div>
                <div className="text-slate-400">Share callouts and one-click Co-Op room codes.</div>
              </div>
              <div className="p-3 rounded-lg bg-[#0A101D] border border-slate-800 space-y-1">
                <Cloud className="w-4 h-4 text-emerald-400" />
                <div className="font-semibold text-slate-100">Cloud Backup</div>
                <div className="text-slate-400">Private owner-only save of your upgrades and bank.</div>
              </div>
            </div>

            {errorMsg && (
              <div className="w-full px-3.5 py-2.5 rounded-lg bg-rose-500/10 border border-rose-500/40 text-xs text-rose-200">
                {errorMsg}
              </div>
            )}

            <button
              type="button"
              onClick={handleSignIn}
              disabled={busy}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <LogIn className="w-4 h-4" />
              <span>{busy ? 'Signing in...' : 'Sign In with Google'}</span>
            </button>
          </div>
        ) : (
          <>
            {/* Navigation & Callsign Strip */}
            <div className="shrink-0 px-5 sm:px-6 py-3 bg-[#090E1A] border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.uiClick();
                    setErrorMsg(null);
                    setNoticeMsg(null);
                    setTab('leaderboard');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                    tab === 'leaderboard'
                      ? 'bg-[#16213A] text-amber-400 border border-amber-400/40'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  <Trophy className="w-3.5 h-3.5" />
                  <span>Hall of Fame</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.uiClick();
                    setErrorMsg(null);
                    setNoticeMsg(null);
                    setTab('wall');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                    tab === 'wall'
                      ? 'bg-[#16213A] text-sky-300 border border-sky-400/40'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Message Wall</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.uiClick();
                    setErrorMsg(null);
                    setNoticeMsg(null);
                    setTab('cloud');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                    tab === 'cloud'
                      ? 'bg-[#16213A] text-emerald-300 border border-emerald-400/40'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  <Cloud className="w-3.5 h-3.5" />
                  <span>Cloud Save</span>
                </button>
              </div>

              <div className="flex items-center gap-2 text-xs">
                <label htmlFor="wall-callsign" className="text-slate-400 whitespace-nowrap">
                  Callsign
                </label>
                <input
                  id="wall-callsign"
                  type="text"
                  maxLength={WALL_LIMITS.maxCallsignLength}
                  value={callsign}
                  onChange={(e) => onChangeCallsign(e.target.value)}
                  placeholder="Commander"
                  className="w-32 px-2.5 py-1.5 rounded-md bg-[#0D1321] border border-slate-700 text-slate-100 text-xs focus:outline-none focus:border-amber-400"
                />
              </div>
            </div>

            {/* Feedback Banner */}
            {(errorMsg || noticeMsg) && (
              <div className="shrink-0 px-5 sm:px-6 pt-3">
                {errorMsg ? (
                  <div className="px-3.5 py-2 rounded-lg bg-rose-500/10 border border-rose-500/40 text-xs text-rose-200">
                    {errorMsg}
                  </div>
                ) : (
                  <div className="px-3.5 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/40 text-xs text-emerald-200">
                    {noticeMsg}
                  </div>
                )}
              </div>
            )}

            {/* Tab Body */}
            <div className="flex-1 min-h-0 overflow-y-auto p-5 sm:p-6">
              {/* TAB 1: HALL OF FAME */}
              {tab === 'leaderboard' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-lg bg-[#0A101D] border border-slate-800">
                    <div className="space-y-0.5 text-xs">
                      <div className="font-semibold text-slate-100">
                        Your Best Record · {SHIP_SPECS[profile.selectedShip].name}
                      </div>
                      <div className="font-mono tabular-nums text-slate-400">
                        Score {Math.max(profile.highScore, lastRunSummary?.totalScoreEarned ?? 0).toLocaleString()}
                        {' · '}Wave {Math.max(profile.bestWave, lastRunSummary?.waveReached ?? 1)}
                        {' · '}Kills {Math.max(profile.totalKills, lastRunSummary?.enemiesDestroyed ?? 0).toLocaleString()}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void fetchLeaderboard()}
                        disabled={loadingScores || busy}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#121A2C] hover:bg-[#1A2540] border border-slate-700/80 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${loadingScores ? 'animate-spin' : ''}`} />
                        <span>Refresh</span>
                      </button>
                      {myScoreEntry && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteMyScore()}
                          disabled={busy}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/40 text-xs font-medium text-rose-200 transition-colors whitespace-nowrap disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove Mine</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handlePublishScore()}
                        disabled={busy}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition-colors whitespace-nowrap disabled:opacity-50"
                      >
                        <Trophy className="w-3.5 h-3.5" />
                        <span>{myScoreEntry ? 'Update My Record' : 'Post My Record'}</span>
                      </button>
                    </div>
                  </div>

                  {loadingScores && scores.length === 0 ? (
                    <div className="py-12 text-center text-sm text-slate-400">
                      Loading Hall of Fame...
                    </div>
                  ) : scores.length === 0 ? (
                    <div className="py-12 text-center text-sm text-slate-400 border border-dashed border-slate-800 rounded-lg">
                      No pilots posted yet. Click &ldquo;Post My Record&rdquo; to claim the #1 slot.
                    </div>
                  ) : (
                    <div className="border border-slate-800 rounded-lg overflow-hidden">
                      <div className="grid grid-cols-12 gap-2 px-4 py-2.5 bg-[#0A101D] border-b border-slate-800 text-[11px] font-medium text-slate-400">
                        <div className="col-span-1">#</div>
                        <div className="col-span-5">Pilot & Starfighter</div>
                        <div className="col-span-2 text-right">Score</div>
                        <div className="col-span-2 text-right">Wave</div>
                        <div className="col-span-2 text-right">Kills</div>
                      </div>
                      <div className="divide-y divide-slate-800/80">
                        {scores.map((entry, idx) => {
                          const isMe = entry.ownerId === user.uid;
                          const rankColor =
                            idx === 0
                              ? 'text-amber-400 font-bold'
                              : idx === 1
                                ? 'text-slate-200 font-semibold'
                                : idx === 2
                                  ? 'text-amber-600 font-semibold'
                                  : 'text-slate-400';
                          return (
                            <div
                              key={entry.ownerId}
                              className={`grid grid-cols-12 gap-2 px-4 py-3 items-center text-xs sm:text-sm ${
                                isMe ? 'bg-amber-500/8' : 'bg-[#0D1321]'
                              }`}
                            >
                              <div className={`col-span-1 font-mono tabular-nums ${rankColor}`}>
                                {idx + 1}
                              </div>
                              <div className="col-span-5 flex items-center gap-2.5 min-w-0">
                                <ShipPreviewSvg shipId={entry.shipId} className="w-7 h-7 shrink-0" />
                                <div className="min-w-0">
                                  <div className="font-semibold text-slate-100 truncate">
                                    {entry.callsign} {isMe ? '(You)' : ''}
                                  </div>
                                  <div className="text-[11px] text-slate-400 truncate">
                                    {SHIP_SPECS[entry.shipId].name}
                                  </div>
                                </div>
                              </div>
                              <div className="col-span-2 text-right font-mono tabular-nums font-bold text-amber-400">
                                {entry.score.toLocaleString()}
                              </div>
                              <div className="col-span-2 text-right font-mono tabular-nums text-sky-300">
                                {entry.wave}
                              </div>
                              <div className="col-span-2 text-right font-mono tabular-nums text-slate-300">
                                {entry.kills.toLocaleString()}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: MESSAGE WALL */}
              {tab === 'wall' && (
                <div className="space-y-5">
                  <form
                    onSubmit={(e) => void handleCreatePost(e)}
                    className="p-4 rounded-lg bg-[#0A101D] border border-slate-800 space-y-3"
                  >
                    <textarea
                      value={messageDraft}
                      onChange={(e) => setMessageDraft(e.target.value.slice(0, WALL_LIMITS.maxMessageLength))}
                      rows={2}
                      maxLength={WALL_LIMITS.maxMessageLength}
                      placeholder="Post a battle note, strategy tip, or Co-Op invite..."
                      className="w-full px-3 py-2.5 rounded-md bg-[#0D1321] border border-slate-700 text-sm text-slate-100 placeholder:text-slate-500 resize-none focus:outline-none focus:border-sky-400"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-xs">
                        <label htmlFor="wall-room-code" className="text-slate-400 whitespace-nowrap">
                          Co-Op Room Code
                        </label>
                        <input
                          id="wall-room-code"
                          type="text"
                          value={roomCodeDraft}
                          onChange={(e) => setRoomCodeDraft(sanitizeWallRoomCode(e.target.value))}
                          maxLength={WALL_LIMITS.maxRoomCodeLength}
                          placeholder="Optional"
                          className="w-24 px-2.5 py-1.5 rounded-md bg-[#0D1321] border border-slate-700 text-xs font-mono uppercase text-sky-300 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                        />
                        <span className="font-mono tabular-nums text-slate-500">
                          {messageDraft.length}/{WALL_LIMITS.maxMessageLength}
                        </span>
                      </div>

                      <button
                        type="submit"
                        disabled={busy || !sanitizeWallMessage(messageDraft)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs transition-colors whitespace-nowrap disabled:opacity-45"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Post Message</span>
                      </button>
                    </div>
                  </form>

                  {loadingPosts && posts.length === 0 ? (
                    <div className="py-10 text-center text-sm text-slate-400">
                      Loading squadron messages...
                    </div>
                  ) : posts.length === 0 ? (
                    <div className="py-10 text-center text-sm text-slate-400 border border-dashed border-slate-800 rounded-lg">
                      The Pilot Wall is quiet. Post the first squadron message above.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {posts.map((post) => {
                        const isMine = post.authorId === user.uid;
                        const isEditing = editingPostId === post.id;
                        return (
                          <div
                            key={post.id}
                            className="p-4 rounded-lg bg-[#0A101D] border border-slate-800 space-y-2.5"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <ShipPreviewSvg shipId={post.shipId} className="w-8 h-8 shrink-0" />
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                                    <span className="font-semibold text-slate-100">
                                      {post.authorName}
                                    </span>
                                    <span className="text-slate-600">·</span>
                                    <span className="font-mono tabular-nums text-amber-400">
                                      Best {post.bestScore.toLocaleString()}
                                    </span>
                                    <span className="text-slate-600">·</span>
                                    <span className="font-mono tabular-nums text-slate-400">
                                      Wave {post.bestWave}
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-slate-500">
                                    {SHIP_SPECS[post.shipId].name} · {formatRelativeTime(post.createdAt)}
                                  </div>
                                </div>
                              </div>

                              {isMine && !isEditing && (
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => handleStartEdit(post)}
                                    aria-label="Edit message"
                                    className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-100 transition-colors"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeletePost(post.id)}
                                    aria-label="Delete message"
                                    className="p-1.5 rounded hover:bg-rose-500/15 text-slate-400 hover:text-rose-300 transition-colors"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              )}
                            </div>

                            {isEditing ? (
                              <div className="space-y-2 pt-1">
                                <textarea
                                  value={editDraft}
                                  onChange={(e) =>
                                    setEditDraft(e.target.value.slice(0, WALL_LIMITS.maxMessageLength))
                                  }
                                  rows={2}
                                  maxLength={WALL_LIMITS.maxMessageLength}
                                  className="w-full px-3 py-2 rounded-md bg-[#0D1321] border border-slate-700 text-sm text-slate-100 resize-none focus:outline-none focus:border-sky-400"
                                />
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <input
                                    type="text"
                                    value={editRoomDraft}
                                    onChange={(e) =>
                                      setEditRoomDraft(sanitizeWallRoomCode(e.target.value))
                                    }
                                    maxLength={WALL_LIMITS.maxRoomCodeLength}
                                    placeholder="Room code"
                                    className="w-24 px-2.5 py-1.5 rounded-md bg-[#0D1321] border border-slate-700 text-xs font-mono uppercase text-sky-300 focus:outline-none focus:border-sky-400"
                                  />
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => setEditingPostId(null)}
                                      className="px-3 py-1.5 rounded-md text-xs text-slate-400 hover:text-slate-200"
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void handleSaveEdit(post.id)}
                                      disabled={busy}
                                      className="px-3.5 py-1.5 rounded-md bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs whitespace-nowrap disabled:opacity-50"
                                    >
                                      Save
                                    </button>
                                  </div>
                                </div>
                              </div>
                            ) : (
                              <>
                                <p className="text-sm text-slate-200 leading-relaxed whitespace-pre-wrap break-words">
                                  {post.message}
                                </p>
                                {post.roomCode && (
                                  <div className="pt-1 flex items-center justify-between gap-3">
                                    <span className="font-mono text-xs text-sky-300">
                                      Squadron Room {post.roomCode}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        soundEngine.uiClick();
                                        onJoinRoomFromWall(post.roomCode);
                                      }}
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/50 text-xs font-semibold text-sky-200 transition-colors whitespace-nowrap"
                                    >
                                      <Users className="w-3.5 h-3.5 text-sky-400" />
                                      <span>Join Room</span>
                                    </button>
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: CLOUD SAVE */}
              {tab === 'cloud' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Local Device Profile */}
                    <div className="p-5 rounded-lg bg-[#0A101D] border border-slate-800 space-y-3">
                      <div className="text-xs font-semibold text-slate-300">This Device</div>
                      <div className="flex items-center gap-3">
                        <ShipPreviewSvg shipId={profile.selectedShip} className="w-10 h-10 shrink-0" />
                        <div>
                          <div className="font-semibold text-slate-100">{effectiveCallsign}</div>
                          <div className="text-xs text-slate-400">
                            {SHIP_SPECS[profile.selectedShip].name}
                          </div>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800 text-xs font-mono tabular-nums">
                        <div className="text-slate-400">
                          High Score <span className="block text-amber-400 font-bold text-sm">{profile.highScore.toLocaleString()}</span>
                        </div>
                        <div className="text-slate-400">
                          Best Wave <span className="block text-slate-100 font-semibold text-sm">{profile.bestWave}</span>
                        </div>
                        <div className="text-slate-400">
                          Banked Score <span className="block text-emerald-400 font-semibold text-sm">{profile.bankedScore.toLocaleString()}</span>
                        </div>
                        <div className="text-slate-400">
                          Upgrades <span className="block text-sky-300 font-semibold text-sm">{totalLocalUpgrades}/25</span>
                        </div>
                      </div>
                    </div>

                    {/* Private Cloud Profile */}
                    <div className="p-5 rounded-lg bg-[#0A101D] border border-slate-800 space-y-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-emerald-300">Private Cloud Backup</span>
                        {cloudProfile?.updatedAt && (
                          <span className="text-slate-500">
                            {formatRelativeTime(cloudProfile.updatedAt)}
                          </span>
                        )}
                      </div>

                      {loadingCloud ? (
                        <div className="py-6 text-xs text-slate-400">Checking cloud backup...</div>
                      ) : !cloudProfile ? (
                        <div className="py-6 text-xs text-slate-400">
                          No cloud backup saved yet. Upload your progress to sync upgrades and high
                          scores across devices.
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center gap-3">
                            <ShipPreviewSvg shipId={cloudProfile.selectedShip} className="w-10 h-10 shrink-0" />
                            <div>
                              <div className="font-semibold text-slate-100">{cloudProfile.callsign}</div>
                              <div className="text-xs text-slate-400">
                                {SHIP_SPECS[cloudProfile.selectedShip].name}
                              </div>
                            </div>
                          </div>
                          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800 text-xs font-mono tabular-nums">
                            <div className="text-slate-400">
                              High Score <span className="block text-amber-400 font-bold text-sm">{cloudProfile.highScore.toLocaleString()}</span>
                            </div>
                            <div className="text-slate-400">
                              Best Wave <span className="block text-slate-100 font-semibold text-sm">{cloudProfile.bestWave}</span>
                            </div>
                            <div className="text-slate-400">
                              Banked Score <span className="block text-emerald-400 font-semibold text-sm">{cloudProfile.bankedScore.toLocaleString()}</span>
                            </div>
                            <div className="text-slate-400">
                              Upgrades <span className="block text-sky-300 font-semibold text-sm">{totalCloudUpgrades}/25</span>
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => void fetchCloudProfile()}
                      disabled={loadingCloud || busy}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-[#121A2C] hover:bg-[#19243D] border border-slate-700/80 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${loadingCloud ? 'animate-spin' : ''}`} />
                      <span>Check Cloud</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleRestoreFromCloud}
                      disabled={!cloudProfile || busy}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/50 text-xs font-semibold text-sky-200 transition-colors whitespace-nowrap disabled:opacity-40"
                    >
                      <CloudDownload className="w-4 h-4" />
                      <span>Restore to Device</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleUploadCloudSave()}
                      disabled={busy}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition-colors whitespace-nowrap disabled:opacity-50"
                    >
                      <CloudUpload className="w-4 h-4" />
                      <span>Merge &amp; Back Up</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
