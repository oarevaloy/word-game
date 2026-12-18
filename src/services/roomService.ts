import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  type Timestamp,
  type Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  calculateRoundPoints,
  type DifficultyMode,
  doesTranscriptMatchWord,
  generateCard,
  getActiveWord,
  getCardWords,
  RING_META,
  type WordCard,
} from '../data/words';

export type RoomStatus = 'waiting' | 'playing' | 'finished';
export type RoundStatus = 'active' | 'won' | 'skipped';

export interface RoomDoc {
  code: string;
  name: string;
  hostId: string;
  hostName: string;
  status: RoomStatus;
  roundStatus: RoundStatus;
  roundIndex: number;
  totalRounds: number;
  difficulty: DifficultyMode;
  currentCard: WordCard;
  hintRevealed: boolean;
  roundStartedAt?: Timestamp | null;
  roundWinnerId: string;
  roundWinnerName: string;
  roundWinPoints: number;
  roundWinWord: string;
  memberIds: string[];
  usedWords: string[];
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface PlayerDoc {
  uid: string;
  displayName: string;
  avatarColor: string;
  score: number;
  cardsWon: number;
  streak: number;
  isMicOn: boolean;
  joinedAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

const ROOM_CREATOR_EMAIL = 'osarlo22@gmail.com';

const AVATAR_PALETTE = [
  '#C8432B',
  '#176B78',
  '#B87A0B',
  '#2E6F40',
  '#8C3B5E',
  '#3A5A8C',
  '#A6531C',
  '#4A6B3A',
];

function pickAvatarColor(uid: string): string {
  let hash = 0;
  for (let i = 0; i < uid.length; i++) {
    hash = (hash * 31 + uid.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}

function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return code;
}

export function sanitizeDisplayName(raw: string, fallback: string): string {
  const cleaned = raw.trim().slice(0, 40);
  if (cleaned.length >= 1) return cleaned;
  return fallback.trim().slice(0, 40) || 'Jugador';
}

export function sanitizeRoomCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

export async function createRoom(
  user: User,
  params: {
    roomName: string;
    displayName: string;
    totalRounds: number;
    difficulty: DifficultyMode;
  }
): Promise<string> {
  if (!user.emailVerified || user.email?.toLowerCase() !== ROOM_CREATOR_EMAIL) {
    throw new Error(
      'Solo el anfitrión autorizado puede crear nuevas salas. Únete con un código de sala.'
    );
  }

  const displayName = sanitizeDisplayName(
    params.displayName,
    user.displayName || 'Anfitrión'
  );
  const roomName =
    params.roomName.trim().slice(0, 60) || `Sala de ${displayName}`;
  const totalRounds = Math.min(30, Math.max(3, Math.round(params.totalRounds)));
  const difficulty = params.difficulty;

  let code = generateRoomCode();
  for (let attempt = 0; attempt < 6; attempt++) {
    const candidateRef = doc(db, 'rooms', code);
    try {
      const snap = await getDoc(candidateRef);
      if (!snap.exists()) break;
      code = generateRoomCode();
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `rooms/${code}`);
    }
  }

  const roomRef = doc(db, 'rooms', code);
  const playerRef = doc(db, 'rooms', code, 'players', user.uid);
  const initialCard = generateCard(difficulty, []);

  try {
    await setDoc(roomRef, {
      code,
      name: roomName,
      hostId: user.uid,
      hostName: displayName,
      status: 'waiting',
      roundStatus: 'active',
      roundIndex: 0,
      totalRounds,
      difficulty,
      currentCard: initialCard,
      hintRevealed: false,
      roundStartedAt: serverTimestamp(),
      roundWinnerId: '',
      roundWinnerName: '',
      roundWinPoints: 0,
      roundWinWord: '',
      memberIds: [user.uid],
      usedWords: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `rooms/${code}`);
  }

  try {
    await setDoc(playerRef, {
      uid: user.uid,
      displayName,
      avatarColor: pickAvatarColor(user.uid),
      score: 0,
      cardsWon: 0,
      streak: 0,
      isMicOn: false,
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `rooms/${code}/players/${user.uid}`);
  }

  return code;
}

export async function joinRoom(
  user: User,
  rawCode: string,
  rawDisplayName: string
): Promise<{ ok: true; code: string } | { ok: false; reason: string }> {
  const code = sanitizeRoomCode(rawCode);
  if (code.length !== 6) {
    return { ok: false, reason: 'El código de sala debe tener 6 caracteres.' };
  }

  const roomRef = doc(db, 'rooms', code);
  let roomData: RoomDoc;
  try {
    const snap = await getDoc(roomRef);
    if (!snap.exists()) {
      return {
        ok: false,
        reason: `No encontramos ninguna sala con el código ${code}.`,
      };
    }
    roomData = snap.data() as RoomDoc;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `rooms/${code}`);
  }

  const alreadyMember = roomData.memberIds.includes(user.uid);
  if (!alreadyMember && roomData.memberIds.length >= 12) {
    return {
      ok: false,
      reason: 'Esta sala ya alcanzó el máximo de 12 jugadores.',
    };
  }

  const displayName = sanitizeDisplayName(
    rawDisplayName,
    user.displayName || 'Jugador'
  );

  if (!alreadyMember) {
    try {
      await updateDoc(roomRef, {
        memberIds: arrayUnion(user.uid),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `rooms/${code}`);
    }
  }

  const playerRef = doc(db, 'rooms', code, 'players', user.uid);
  try {
    const existing = await getDoc(playerRef);
    if (existing.exists()) {
      await updateDoc(playerRef, {
        displayName,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(playerRef, {
        uid: user.uid,
        displayName,
        avatarColor: pickAvatarColor(user.uid),
        score: 0,
        cardsWon: 0,
        streak: 0,
        isMicOn: false,
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `rooms/${code}/players/${user.uid}`);
  }

  return { ok: true, code };
}

export async function leaveRoom(user: User, code: string): Promise<void> {
  const roomRef = doc(db, 'rooms', code);
  const playerRef = doc(db, 'rooms', code, 'players', user.uid);
  try {
    await deleteDoc(playerRef);
  } catch {
    // Si el jugador ya no estaba registrado, continuar
  }
  try {
    await updateDoc(roomRef, {
      memberIds: arrayRemove(user.uid),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Si el anfitrión cerró la sala o ya salió, ignorar
  }
}

export async function startGame(user: User, code: string): Promise<void> {
  const roomRef = doc(db, 'rooms', code);
  let room: RoomDoc;
  try {
    const snap = await getDoc(roomRef);
    if (!snap.exists()) throw new Error('Sala no encontrada.');
    room = snap.data() as RoomDoc;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `rooms/${code}`);
  }

  if (room.hostId !== user.uid) {
    throw new Error('Solo el anfitrión puede iniciar la partida.');
  }

  const prevUsed = Array.isArray(room.usedWords) ? room.usedWords : [];
  const firstCard = generateCard(room.difficulty, prevUsed);
  const firstWords = getCardWords(firstCard);

  let playersSnap;
  try {
    playersSnap = await getDocs(collection(db, 'rooms', code, 'players'));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `rooms/${code}/players`);
  }

  const batch = writeBatch(db);
  batch.update(roomRef, {
    status: 'playing',
    roundStatus: 'active',
    roundIndex: 1,
    currentCard: firstCard,
    hintRevealed: false,
    roundStartedAt: serverTimestamp(),
    roundWinnerId: '',
    roundWinnerName: '',
    roundWinPoints: 0,
    roundWinWord: '',
    usedWords: firstWords,
    updatedAt: serverTimestamp(),
  });

  playersSnap.forEach((docSnap) => {
    batch.update(docSnap.ref, {
      score: 0,
      cardsWon: 0,
      streak: 0,
      updatedAt: serverTimestamp(),
    });
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `rooms/${code}`);
  }
}

async function runWinClaimTransaction(
  user: User,
  code: string,
  alternatives: string[],
  useBasePointsOnly: boolean
): Promise<{ matched: boolean; won: boolean; points: number; word: string }> {
  const roomRef = doc(db, 'rooms', code);
  const playerRef = doc(db, 'rooms', code, 'players', user.uid);

  return runTransaction(db, async (tx) => {
    const roomSnap = await tx.get(roomRef);
    if (!roomSnap.exists()) {
      return { matched: false, won: false, points: 0, word: '' };
    }
    const room = roomSnap.data() as RoomDoc;
    if (
      room.status !== 'playing' ||
      room.roundStatus !== 'active' ||
      room.roundWinnerId !== '' ||
      !room.memberIds.includes(user.uid)
    ) {
      return { matched: false, won: false, points: 0, word: '' };
    }

    const activeWord = getActiveWord(room.currentCard);
    const matched = alternatives.some((alt) =>
      doesTranscriptMatchWord(alt, activeWord)
    );
    if (!matched) {
      return { matched: false, won: false, points: 0, word: '' };
    }

    const playerSnap = await tx.get(playerRef);
    if (!playerSnap.exists()) {
      return { matched: true, won: false, points: 0, word: activeWord };
    }
    const player = playerSnap.data() as PlayerDoc;
    const activeRing = room.currentCard.activeRing;
    const startedMs = room.roundStartedAt?.toMillis?.() ?? Date.now();
    // Margen conservador de 1s para compensar latencia frente a request.time en reglas
    const points = useBasePointsOnly
      ? RING_META[activeRing].basePoints
      : calculateRoundPoints(activeRing, startedMs, Date.now() + 1000);

    tx.update(roomRef, {
      roundStatus: 'won',
      roundWinnerId: user.uid,
      roundWinnerName: player.displayName,
      roundWinPoints: points,
      roundWinWord: activeWord,
      updatedAt: serverTimestamp(),
    });

    tx.update(playerRef, {
      score: player.score + points,
      cardsWon: player.cardsWon + 1,
      streak: player.streak + 1,
      updatedAt: serverTimestamp(),
    });

    return { matched: true, won: true, points, word: activeWord };
  });
}

export async function submitGuess(
  user: User,
  code: string,
  alternatives: string[]
): Promise<{ matched: boolean; won: boolean; points: number; word: string }> {
  try {
    return await runWinClaimTransaction(user, code, alternatives, false);
  } catch (err: unknown) {
    // Si el reloj del dispositivo estaba atrasado respecto al servidor, reintentar con puntos base
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('permission-denied') || msg.includes('Missing or insufficient permissions')) {
      try {
        return await runWinClaimTransaction(user, code, alternatives, true);
      } catch (retryErr) {
        handleFirestoreError(retryErr, OperationType.UPDATE, `rooms/${code}`);
      }
    }
    handleFirestoreError(err, OperationType.UPDATE, `rooms/${code}`);
  }
}

export async function revealHint(_user: User, code: string): Promise<void> {
  const roomRef = doc(db, 'rooms', code);
  try {
    await updateDoc(roomRef, {
      hintRevealed: true,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `rooms/${code}`);
  }
}

export async function skipRound(_user: User, code: string): Promise<void> {
  const roomRef = doc(db, 'rooms', code);
  try {
    const snap = await getDoc(roomRef);
    if (!snap.exists()) return;
    const room = snap.data() as RoomDoc;
    await updateDoc(roomRef, {
      roundStatus: 'skipped',
      roundWinWord: getActiveWord(room.currentCard),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `rooms/${code}`);
  }
}

export async function advanceRound(_user: User, code: string): Promise<void> {
  const roomRef = doc(db, 'rooms', code);
  let room: RoomDoc;
  try {
    const snap = await getDoc(roomRef);
    if (!snap.exists()) return;
    room = snap.data() as RoomDoc;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `rooms/${code}`);
  }

  if (room.status !== 'playing' || room.roundStatus === 'active') return;

  if (room.roundIndex >= room.totalRounds) {
    try {
      await updateDoc(roomRef, {
        status: 'finished',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `rooms/${code}`);
    }
    return;
  }

  const prevUsed = Array.isArray(room.usedWords) ? room.usedWords : [];
  const nextCard = generateCard(room.difficulty, prevUsed);
  const nextUsed = [...prevUsed, ...getCardWords(nextCard)];

  try {
    await updateDoc(roomRef, {
      roundStatus: 'active',
      roundIndex: room.roundIndex + 1,
      currentCard: nextCard,
      hintRevealed: false,
      roundStartedAt: serverTimestamp(),
      roundWinnerId: '',
      roundWinnerName: '',
      roundWinPoints: 0,
      roundWinWord: '',
      usedWords: nextUsed,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `rooms/${code}`);
  }
}

export async function updateMicStatus(
  user: User,
  code: string,
  isMicOn: boolean
): Promise<void> {
  const playerRef = doc(db, 'rooms', code, 'players', user.uid);
  try {
    await updateDoc(playerRef, {
      isMicOn,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ignorar errores transitorios al salir de la sala
  }
}

export function subscribeToRoom(
  code: string,
  onData: (room: RoomDoc | null) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const roomRef = doc(db, 'rooms', code);
  return onSnapshot(
    roomRef,
    (snap) => {
      onData(snap.exists() ? (snap.data() as RoomDoc) : null);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, `rooms/${code}`);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export function subscribeToPlayers(
  code: string,
  onData: (players: PlayerDoc[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const playersRef = collection(db, 'rooms', code, 'players');
  return onSnapshot(
    playersRef,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as PlayerDoc)
        .sort((a, b) => b.score - a.score || b.cardsWon - a.cardsWon);
      onData(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, `rooms/${code}/players`);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export function subscribeToMyRooms(
  uid: string,
  onData: (rooms: RoomDoc[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'rooms'),
    where('memberIds', 'array-contains', uid),
    limit(12)
  );
  return onSnapshot(
    q,
    (snap) => {
      const rooms = snap.docs
        .map((d) => d.data() as RoomDoc)
        .sort((a, b) => {
          const tA = a.updatedAt?.toMillis?.() ?? 0;
          const tB = b.updatedAt?.toMillis?.() ?? 0;
          return tB - tA;
        });
      onData(rooms);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'rooms');
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}
