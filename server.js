import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import {
  calculateRoundPoints,
  doesTranscriptMatchWord,
  generateCard,
  getActiveWord,
  getCardWords,
} from './shared/words.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const firebaseConfig = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'firebase-applet-config.json'), 'utf8')
);

const adminApp = initializeApp({
  projectId: firebaseConfig.projectId,
});
const adminAuth = getAuth(adminApp);
const adminDb = getFirestore(adminApp, firebaseConfig.firestoreDatabaseId);

const app = express();
const distDir = path.join(__dirname, 'dist');

app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));

app.use((_req, res, next) => {
  res.setHeader('Permissions-Policy', 'microphone=(self)');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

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

const VALID_DIFFICULTIES = new Set(['mixto', 'facil', 'medio', 'dificil']);
const ROOM_CODE_REGEX = /^[A-Z0-9]{6}$/;

function pickAvatarColor(uid) {
  let hash = 0;
  for (let i = 0; i < uid.length; i++) {
    hash = (hash * 31 + uid.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}

function generateRoomCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return code;
}

function sanitizeDisplayName(raw, fallback) {
  const cleaned = String(raw || '').trim().slice(0, 40);
  if (cleaned.length >= 1) return cleaned;
  return String(fallback || 'Jugador').trim().slice(0, 40) || 'Jugador';
}

function sanitizeRoomCode(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}

const ROOM_CREATOR_EMAIL = 'osarlo22@gmail.com';

async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Se requiere iniciar sesión con Google.' });
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken) {
    return res.status(401).json({ error: 'Token de sesión inválido.' });
  }
  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    req.user = {
      uid: decoded.uid,
      name: decoded.name || 'Jugador',
      email: typeof decoded.email === 'string' ? decoded.email.toLowerCase() : '',
      emailVerified: decoded.email_verified === true,
    };
    return next();
  } catch (err) {
    console.error('Auth verification failed:', err instanceof Error ? err.message : String(err));
    return res.status(401).json({ error: 'Tu sesión expiró. Vuelve a iniciar sesión.' });
  }
}

app.get('/healthz', (_req, res) => {
  res.status(200).json({ status: 'ok' });
});

// 1. Crear sala (solo cuenta autorizada)
app.post('/api/rooms', requireAuth, async (req, res) => {
  try {
    const { uid, name, email, emailVerified } = req.user;
    if (!emailVerified || email !== ROOM_CREATOR_EMAIL) {
      return res.status(403).json({
        error: 'Solo el anfitrión autorizado puede crear nuevas salas. Únete con un código de sala.',
      });
    }
    const displayName = sanitizeDisplayName(req.body?.displayName, name);
    const roomName =
      String(req.body?.roomName || '').trim().slice(0, 60) || `Sala de ${displayName}`;
    const rawRounds = Number(req.body?.totalRounds);
    const totalRounds = Number.isFinite(rawRounds)
      ? Math.min(30, Math.max(3, Math.round(rawRounds)))
      : 10;
    const difficulty = VALID_DIFFICULTIES.has(req.body?.difficulty)
      ? req.body.difficulty
      : 'mixto';

    let code = generateRoomCode();
    for (let attempt = 0; attempt < 6; attempt++) {
      const existing = await adminDb.doc(`rooms/${code}`).get();
      if (!existing.exists) break;
      code = generateRoomCode();
    }

    const roomRef = adminDb.doc(`rooms/${code}`);
    const playerRef = adminDb.doc(`rooms/${code}/players/${uid}`);
    const initialCard = generateCard(difficulty, []);

    const batch = adminDb.batch();
    batch.set(roomRef, {
      code,
      name: roomName,
      hostId: uid,
      hostName: displayName,
      status: 'waiting',
      roundStatus: 'active',
      roundIndex: 0,
      totalRounds,
      difficulty,
      currentCard: initialCard,
      hintRevealed: false,
      roundStartedAt: Date.now(),
      roundWinnerId: '',
      roundWinnerName: '',
      roundWinPoints: 0,
      roundWinWord: '',
      memberIds: [uid],
      usedWords: [],
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    batch.set(playerRef, {
      uid,
      displayName,
      avatarColor: pickAvatarColor(uid),
      score: 0,
      cardsWon: 0,
      streak: 0,
      isMicOn: false,
      joinedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    await batch.commit();

    return res.status(201).json({ code });
  } catch (err) {
    console.error('Error creating room:', err);
    return res.status(500).json({ error: 'No se pudo crear la sala.' });
  }
});

// 2. Unirse a sala por código
app.post('/api/rooms/:code/join', requireAuth, async (req, res) => {
  const code = sanitizeRoomCode(req.params.code);
  if (!ROOM_CODE_REGEX.test(code)) {
    return res.status(400).json({ error: 'El código de sala debe tener 6 caracteres.' });
  }

  try {
    const { uid, name } = req.user;
    const displayName = sanitizeDisplayName(req.body?.displayName, name);
    const roomRef = adminDb.doc(`rooms/${code}`);
    const playerRef = adminDb.doc(`rooms/${code}/players/${uid}`);

    const outcome = await adminDb.runTransaction(async (tx) => {
      const roomSnap = await tx.get(roomRef);
      if (!roomSnap.exists) {
        return { ok: false, status: 404, error: `No encontramos ninguna sala con el código ${code}.` };
      }
      const room = roomSnap.data();
      const members = Array.isArray(room.memberIds) ? room.memberIds : [];
      const alreadyMember = members.includes(uid);
      if (!alreadyMember && members.length >= 12) {
        return { ok: false, status: 409, error: 'Esta sala ya alcanzó el máximo de 12 jugadores.' };
      }

      const playerSnap = await tx.get(playerRef);
      if (!alreadyMember) {
        tx.update(roomRef, {
          memberIds: FieldValue.arrayUnion(uid),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      if (playerSnap.exists) {
        tx.update(playerRef, {
          displayName,
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else {
        tx.set(playerRef, {
          uid,
          displayName,
          avatarColor: pickAvatarColor(uid),
          score: 0,
          cardsWon: 0,
          streak: 0,
          isMicOn: false,
          joinedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      return { ok: true, status: 200 };
    });

    if (!outcome.ok) {
      return res.status(outcome.status).json({ error: outcome.error });
    }
    return res.status(200).json({ ok: true, code });
  } catch (err) {
    console.error('Error joining room:', err);
    return res.status(500).json({ error: 'No pudimos conectarte a la sala.' });
  }
});

// 3. Salir de sala
app.post('/api/rooms/:code/leave', requireAuth, async (req, res) => {
  const code = sanitizeRoomCode(req.params.code);
  if (!ROOM_CODE_REGEX.test(code)) {
    return res.status(400).json({ error: 'Código de sala inválido.' });
  }
  try {
    const { uid } = req.user;
    const roomRef = adminDb.doc(`rooms/${code}`);
    const playerRef = adminDb.doc(`rooms/${code}/players/${uid}`);

    await adminDb.runTransaction(async (tx) => {
      const roomSnap = await tx.get(roomRef);
      if (!roomSnap.exists) return;
      tx.delete(playerRef);
      tx.update(roomRef, {
        memberIds: FieldValue.arrayRemove(uid),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error('Error leaving room:', err);
    return res.status(500).json({ error: 'No se pudo salir de la sala.' });
  }
});

// 4. Iniciar o reiniciar partida (solo anfitrión)
app.post('/api/rooms/:code/start', requireAuth, async (req, res) => {
  const code = sanitizeRoomCode(req.params.code);
  if (!ROOM_CODE_REGEX.test(code)) {
    return res.status(400).json({ error: 'Código de sala inválido.' });
  }
  try {
    const { uid } = req.user;
    const roomRef = adminDb.doc(`rooms/${code}`);
    const roomSnap = await roomRef.get();
    if (!roomSnap.exists) {
      return res.status(404).json({ error: 'Sala no encontrada.' });
    }
    const room = roomSnap.data();
    if (room.hostId !== uid) {
      return res.status(403).json({ error: 'Solo el anfitrión puede iniciar la partida.' });
    }
    if (room.status !== 'waiting' && room.status !== 'finished') {
      return res.status(409).json({ error: 'La partida ya está en curso.' });
    }

    const prevUsed = Array.isArray(room.usedWords) ? room.usedWords : [];
    const firstCard = generateCard(room.difficulty, prevUsed);
    const nextUsed = [...prevUsed, ...getCardWords(firstCard)].slice(-300);
    const playersSnap = await adminDb.collection(`rooms/${code}/players`).get();

    const batch = adminDb.batch();
    batch.update(roomRef, {
      status: 'playing',
      roundStatus: 'active',
      roundIndex: 1,
      currentCard: firstCard,
      hintRevealed: false,
      roundStartedAt: Date.now(),
      roundWinnerId: '',
      roundWinnerName: '',
      roundWinPoints: 0,
      roundWinWord: '',
      usedWords: nextUsed,
      updatedAt: FieldValue.serverTimestamp(),
    });

    playersSnap.forEach((docSnap) => {
      batch.update(docSnap.ref, {
        score: 0,
        cardsWon: 0,
        streak: 0,
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    await batch.commit();
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error('Error starting game:', err);
    return res.status(500).json({ error: 'No se pudo iniciar la partida.' });
  }
});

// 5. Verificar palabra dicha por voz o texto (adjudicación atómica con reloj del servidor)
app.post('/api/rooms/:code/guess', requireAuth, async (req, res) => {
  const code = sanitizeRoomCode(req.params.code);
  if (!ROOM_CODE_REGEX.test(code)) {
    return res.status(400).json({ error: 'Código de sala inválido.' });
  }

  const rawAlts = Array.isArray(req.body?.alternatives) ? req.body.alternatives : [];
  const alternatives = rawAlts
    .slice(0, 10)
    .map((item) => String(item || '').trim().slice(0, 80))
    .filter(Boolean);

  if (alternatives.length === 0) {
    return res.status(400).json({ error: 'No se recibió ninguna palabra.' });
  }

  try {
    const { uid } = req.user;
    const roomRef = adminDb.doc(`rooms/${code}`);
    const playerRef = adminDb.doc(`rooms/${code}/players/${uid}`);

    const result = await adminDb.runTransaction(async (tx) => {
      const roomSnap = await tx.get(roomRef);
      if (!roomSnap.exists) {
        return { status: 404, body: { error: 'Sala no encontrada.' } };
      }
      const room = roomSnap.data();
      const members = Array.isArray(room.memberIds) ? room.memberIds : [];
      if (!members.includes(uid)) {
        return { status: 403, body: { error: 'No perteneces a esta sala.' } };
      }
      if (
        room.status !== 'playing' ||
        room.roundStatus !== 'active' ||
        room.roundWinnerId !== ''
      ) {
        return { status: 200, body: { matched: false, won: false, points: 0, word: '' } };
      }

      const activeWord = getActiveWord(room.currentCard);
      const matched = alternatives.some((alt) => doesTranscriptMatchWord(alt, activeWord));
      if (!matched) {
        return { status: 200, body: { matched: false, won: false, points: 0, word: '' } };
      }

      const playerSnap = await tx.get(playerRef);
      if (!playerSnap.exists) {
        return { status: 403, body: { error: 'Jugador no registrado en la sala.' } };
      }
      const player = playerSnap.data();
      const points = calculateRoundPoints(
        room.currentCard.activeRing,
        Number(room.roundStartedAt) || Date.now(),
        Date.now()
      );

      tx.update(roomRef, {
        roundStatus: 'won',
        roundWinnerId: uid,
        roundWinnerName: player.displayName || 'Jugador',
        roundWinPoints: points,
        roundWinWord: activeWord,
        updatedAt: FieldValue.serverTimestamp(),
      });

      tx.update(playerRef, {
        score: (Number(player.score) || 0) + points,
        cardsWon: (Number(player.cardsWon) || 0) + 1,
        streak: (Number(player.streak) || 0) + 1,
        updatedAt: FieldValue.serverTimestamp(),
      });

      return {
        status: 200,
        body: { matched: true, won: true, points, word: activeWord },
      };
    });

    return res.status(result.status).json(result.body);
  } catch (err) {
    console.error('Error adjudicating guess:', err);
    return res.status(500).json({ error: 'Error al validar la respuesta.' });
  }
});

// 6. Revelar pista de primera letra (solo anfitrión)
app.post('/api/rooms/:code/hint', requireAuth, async (req, res) => {
  const code = sanitizeRoomCode(req.params.code);
  if (!ROOM_CODE_REGEX.test(code)) {
    return res.status(400).json({ error: 'Código de sala inválido.' });
  }
  try {
    const { uid } = req.user;
    const roomRef = adminDb.doc(`rooms/${code}`);
    const snap = await roomRef.get();
    if (!snap.exists) return res.status(404).json({ error: 'Sala no encontrada.' });
    const room = snap.data();
    if (room.hostId !== uid) {
      return res.status(403).json({ error: 'Solo el anfitrión puede dar pistas.' });
    }
    if (room.status !== 'playing' || room.roundStatus !== 'active') {
      return res.status(409).json({ error: 'La ronda no está activa.' });
    }
    await roomRef.update({
      hintRevealed: true,
      updatedAt: FieldValue.serverTimestamp(),
    });
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error('Error revealing hint:', err);
    return res.status(500).json({ error: 'No se pudo mostrar la pista.' });
  }
});

// 7. Saltar tarjeta (solo anfitrión)
app.post('/api/rooms/:code/skip', requireAuth, async (req, res) => {
  const code = sanitizeRoomCode(req.params.code);
  if (!ROOM_CODE_REGEX.test(code)) {
    return res.status(400).json({ error: 'Código de sala inválido.' });
  }
  try {
    const { uid } = req.user;
    const roomRef = adminDb.doc(`rooms/${code}`);
    const outcome = await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists) return { status: 404, error: 'Sala no encontrada.' };
      const room = snap.data();
      if (room.hostId !== uid) {
        return { status: 403, error: 'Solo el anfitrión puede saltar tarjetas.' };
      }
      if (room.status !== 'playing' || room.roundStatus !== 'active') {
        return { status: 409, error: 'La ronda ya finalizó.' };
      }
      tx.update(roomRef, {
        roundStatus: 'skipped',
        roundWinWord: getActiveWord(room.currentCard),
        updatedAt: FieldValue.serverTimestamp(),
      });
      return { status: 200 };
    });

    if (outcome.status !== 200) {
      return res.status(outcome.status).json({ error: outcome.error });
    }
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error('Error skipping round:', err);
    return res.status(500).json({ error: 'No se pudo saltar la tarjeta.' });
  }
});

// 8. Avanzar a la siguiente ronda o podio final (solo anfitrión)
app.post('/api/rooms/:code/next', requireAuth, async (req, res) => {
  const code = sanitizeRoomCode(req.params.code);
  if (!ROOM_CODE_REGEX.test(code)) {
    return res.status(400).json({ error: 'Código de sala inválido.' });
  }
  try {
    const { uid } = req.user;
    const roomRef = adminDb.doc(`rooms/${code}`);
    const outcome = await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists) return { status: 404, error: 'Sala no encontrada.' };
      const room = snap.data();
      if (room.hostId !== uid) {
        return { status: 403, error: 'Solo el anfitrión puede avanzar la ronda.' };
      }
      if (room.status !== 'playing' || room.roundStatus === 'active') {
        return { status: 200 };
      }

      if (room.roundIndex >= room.totalRounds) {
        tx.update(roomRef, {
          status: 'finished',
          updatedAt: FieldValue.serverTimestamp(),
        });
        return { status: 200 };
      }

      const prevUsed = Array.isArray(room.usedWords) ? room.usedWords : [];
      const nextCard = generateCard(room.difficulty, prevUsed);
      const nextUsed = [...prevUsed, ...getCardWords(nextCard)].slice(-300);

      tx.update(roomRef, {
        roundStatus: 'active',
        roundIndex: room.roundIndex + 1,
        currentCard: nextCard,
        hintRevealed: false,
        roundStartedAt: Date.now(),
        roundWinnerId: '',
        roundWinnerName: '',
        roundWinPoints: 0,
        roundWinWord: '',
        usedWords: nextUsed,
        updatedAt: FieldValue.serverTimestamp(),
      });
      return { status: 200 };
    });

    if (outcome.status !== 200) {
      return res.status(outcome.status).json({ error: outcome.error });
    }
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error('Error advancing round:', err);
    return res.status(500).json({ error: 'No se pudo avanzar a la siguiente tarjeta.' });
  }
});

// 9. Actualizar indicador visual de micrófono activo
app.post('/api/rooms/:code/mic', requireAuth, async (req, res) => {
  const code = sanitizeRoomCode(req.params.code);
  if (!ROOM_CODE_REGEX.test(code)) {
    return res.status(400).json({ error: 'Código de sala inválido.' });
  }
  const isMicOn = Boolean(req.body?.isMicOn);
  try {
    const { uid } = req.user;
    const roomSnap = await adminDb.doc(`rooms/${code}`).get();
    if (!roomSnap.exists) return res.status(404).json({ error: 'Sala no encontrada.' });
    const members = Array.isArray(roomSnap.data().memberIds) ? roomSnap.data().memberIds : [];
    if (!members.includes(uid)) {
      return res.status(403).json({ error: 'No perteneces a esta sala.' });
    }
    const playerRef = adminDb.doc(`rooms/${code}/players/${uid}`);
    const playerSnap = await playerRef.get();
    if (playerSnap.exists) {
      await playerRef.update({
        isMicOn,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    return res.status(200).json({ ok: true });
  } catch {
    return res.status(200).json({ ok: false });
  }
});

app.use(
  express.static(distDir, {
    maxAge: '1d',
    index: false,
  })
);

app.get('*', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(distDir, 'index.html'));
});

const port = Number(process.env.PORT) || 8080;
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

app.listen(port, host, () => {
  console.log(`Letra a Letra escuchando en http://localhost:${port}`);
});
