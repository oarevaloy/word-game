import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  type Timestamp,
  type Unsubscribe,
  where,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { DifficultyMode, WordCard } from '../data/words';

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
  roundStartedAt: number;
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

export function sanitizeRoomCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

async function apiPost<T>(
  user: User,
  endpoint: string,
  payload: Record<string, unknown> = {}
): Promise<T> {
  const token = await user.getIdToken();
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      typeof data?.error === 'string'
        ? data.error
        : 'Error de comunicación con el servidor.';
    throw new Error(msg);
  }
  return data as T;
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
  const data = await apiPost<{ code: string }>(user, '/api/rooms', params);
  return data.code;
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
  try {
    const data = await apiPost<{ ok: true; code: string }>(
      user,
      `/api/rooms/${code}/join`,
      { displayName: rawDisplayName }
    );
    return { ok: true, code: data.code };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : 'No pudimos conectarte a la sala.',
    };
  }
}

export async function leaveRoom(user: User, code: string): Promise<void> {
  await apiPost(user, `/api/rooms/${code}/leave`);
}

export async function startGame(user: User, code: string): Promise<void> {
  await apiPost(user, `/api/rooms/${code}/start`);
}

export async function submitGuess(
  user: User,
  code: string,
  alternatives: string[]
): Promise<{ matched: boolean; won: boolean; points: number; word: string }> {
  return apiPost<{ matched: boolean; won: boolean; points: number; word: string }>(
    user,
    `/api/rooms/${code}/guess`,
    { alternatives }
  );
}

export async function revealHint(user: User, code: string): Promise<void> {
  await apiPost(user, `/api/rooms/${code}/hint`);
}

export async function skipRound(user: User, code: string): Promise<void> {
  await apiPost(user, `/api/rooms/${code}/skip`);
}

export async function advanceRound(user: User, code: string): Promise<void> {
  await apiPost(user, `/api/rooms/${code}/next`);
}

export async function updateMicStatus(
  user: User,
  code: string,
  isMicOn: boolean
): Promise<void> {
  try {
    await apiPost(user, `/api/rooms/${code}/mic`, { isMicOn });
  } catch {
    // Ignorar errores transitorios de estado visual del micrófono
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
