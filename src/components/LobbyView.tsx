import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Play,
  PlusCircle,
  Pointer,
  Trophy,
  Users,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { type DifficultyMode, RING_META } from '../data/words';
import {
  createRoom,
  joinRoom,
  type RoomDoc,
  sanitizeRoomCode,
  subscribeToMyRooms,
} from '../services/roomService';

interface LobbyViewProps {
  user: User | null;
  initialRoomCode: string;
  onEnsureAuth: () => Promise<User | null>;
  onEnsureAnonymous: () => Promise<User | null>;
  onEnterRoom: (code: string) => void;
  onError: (msg: string) => void;
}

const DIFFICULTY_OPTIONS: { value: DifficultyMode; label: string }[] = [
  { value: 'mixto', label: 'Mixto (3 anillos)' },
  { value: 'facil', label: 'Fácil (Interior · 5-6 letras)' },
  { value: 'medio', label: 'Medio (Central · 7-8 letras)' },
  { value: 'dificil', label: 'Difícil (Exterior · 9-11 letras)' },
];

const ROOM_CREATOR_EMAIL = 'osarlo22@gmail.com';

export const LobbyView: React.FC<LobbyViewProps> = ({
  user,
  initialRoomCode,
  onEnsureAuth,
  onEnsureAnonymous,
  onEnterRoom,
  onError,
}) => {
  const canCreateRoom = Boolean(
    user &&
      !user.isAnonymous &&
      user.emailVerified &&
      user.email?.toLowerCase() === ROOM_CREATOR_EMAIL
  );

  const [activeTab, setActiveTab] = useState<'join' | 'create'>(
    canCreateRoom && !initialRoomCode ? 'create' : 'join'
  );
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [roomName, setRoomName] = useState('');
  const [totalRounds, setTotalRounds] = useState(10);
  const [difficulty, setDifficulty] = useState<DifficultyMode>('mixto');
  const [joinCode, setJoinCode] = useState(initialRoomCode);
  const [busy, setBusy] = useState(false);
  const [myRooms, setMyRooms] = useState<RoomDoc[]>([]);

  useEffect(() => {
    if (user?.displayName && !displayName) {
      setDisplayName(user.displayName);
    }
  }, [user, displayName]);

  useEffect(() => {
    if (!canCreateRoom) {
      setActiveTab('join');
    } else if (!initialRoomCode) {
      setActiveTab('create');
    }
  }, [canCreateRoom, initialRoomCode]);

  useEffect(() => {
    if (initialRoomCode) {
      setJoinCode(initialRoomCode);
      setActiveTab('join');
    }
  }, [initialRoomCode]);

  useEffect(() => {
    if (!user) {
      setMyRooms([]);
      return;
    }
    const unsub = subscribeToMyRooms(
      user.uid,
      (rooms) => setMyRooms(rooms),
      () => {}
    );
    return () => unsub();
  }, [user]);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const authed = await onEnsureAuth();
      if (!authed) return;
      const code = await createRoom(authed, {
        roomName,
        displayName: displayName || authed.displayName || 'Anfitrión',
        totalRounds,
        difficulty,
      });
      onEnterRoom(code);
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : 'No se pudo crear la sala. Inténtalo de nuevo.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = sanitizeRoomCode(joinCode);
    if (cleaned.length !== 6) {
      onError('Introduce un código de sala válido de 6 caracteres.');
      return;
    }
    const chosenName = displayName.trim();
    if (!chosenName && (!user || user.isAnonymous)) {
      onError('Escribe tu nombre para unirte a la partida.');
      return;
    }
    setBusy(true);
    try {
      const authed = await onEnsureAnonymous();
      if (!authed) return;
      const res = await joinRoom(
        authed,
        cleaned,
        chosenName || authed.displayName || 'Jugador'
      );
      if (!res.ok) {
        onError(res.reason);
        return;
      }
      onEnterRoom(res.code);
    } catch {
      onError('No pudimos conectarte a la sala. Verifica el código.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="lobby-layout lobby-multiplayer-only">
      {/* Columna izquierda: presentación y reglas del juego */}
      <section className="lobby-intro" aria-label="Cómo se juega a Letra a Letra">
        <p className="eyebrow-label">JUEGO MULTIJUGADOR EN VIVO</p>
        <h1 className="hero-title lobby-hero-title">
          Descubre la palabra en el círculo y márcala antes que nadie
        </h1>
        <p className="lobby-lead">
          Todos los jugadores ven la misma tarjeta circular en tiempo real. Lee el anillo del color activo en sentido horario, toca las 2 primeras letras de la palabra y suma puntos por rapidez.
        </p>

        <div className="ring-legend-row" aria-label="Anillos de dificultad">
          {(['outer', 'middle', 'inner'] as const).map((ringId) => {
            const meta = RING_META[ringId];
            return (
              <div key={ringId} className="ring-legend-chip">
                <span
                  className="ring-color-dot"
                  style={{ backgroundColor: meta.hex }}
                  aria-hidden="true"
                />
                <div>
                  <strong>{meta.shortLabel}</strong>
                  <small>{meta.basePoints} pts</small>
                </div>
              </div>
            );
          })}
        </div>

        <div className="rules-brief">
          <h2>¿Cómo se juega?</h2>
          <ol>
            <li>
              <strong>Únete a una sala</strong> con el código de 6 caracteres o el enlace que comparta el anfitrión.
            </li>
            <li>
              <strong>Mira el centro de la tarjeta</strong> para saber en qué anillo (Terracota, Turquesa o Ámbar) está escondida la palabra.
            </li>
            <li>
              <strong>Toca la 1.ª y 2.ª letra</strong> de la palabra en sentido horario sobre el anillo: el primero en marcarla gana la ronda.
            </li>
            <li>
              <strong>Puntuación por rapidez:</strong> sumas los puntos base del anillo (<strong>100</strong> Exterior, <strong>80</strong> Medio, <strong>60</strong> Interior) más un <strong>bono de hasta +50 pts</strong> que desciende gradualmente durante los primeros <strong>20 segundos</strong>.
            </li>
          </ol>
          <div className="rules-highlights">
            <span>
              <Pointer size={14} /> Control táctil rápido (compatible con llamadas)
            </span>
            <span>
              <Trophy size={14} /> Base + hasta +50 pts por rapidez
            </span>
          </div>
        </div>
      </section>

      {/* Columna derecha: Crear (solo anfitrión autorizado) o Unirse a una Sala */}
      <aside className="multiplayer-panel" aria-label="Salas multijugador">
        <div className="panel-card">
          <div className="panel-heading">
            <Users size={20} />
            <h2>Juega con amigos</h2>
          </div>
          <p className="panel-subtitle">
            {canCreateRoom
              ? 'Crea una sala privada o únete con un código de 6 letras. Todos ven la misma tarjeta y el primero en marcar la palabra gana.'
              : 'Únete a una partida con el código de 6 caracteres que compartió el anfitrión. Todos ven la misma tarjeta en vivo.'}
          </p>

          {canCreateRoom && (
            <div className="segmented-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                id="tab-create-room"
                aria-selected={activeTab === 'create'}
                className={`segmented-tab ${activeTab === 'create' ? 'active' : ''}`}
                onClick={() => setActiveTab('create')}
              >
                <PlusCircle size={16} />
                <span>Crear sala</span>
              </button>
              <button
                type="button"
                role="tab"
                id="tab-join-room"
                aria-selected={activeTab === 'join'}
                className={`segmented-tab ${activeTab === 'join' ? 'active' : ''}`}
                onClick={() => setActiveTab('join')}
              >
                <Play size={16} />
                <span>Unirse con código</span>
              </button>
            </div>
          )}

          {canCreateRoom && activeTab === 'create' ? (
            <form className="panel-form" onSubmit={handleCreateRoom}>
              <div className="field-group">
                <label htmlFor="input-host-name">Tu nombre en la partida</label>
                <input
                  id="input-host-name"
                  type="text"
                  className="text-input"
                  placeholder="Ej. Sofía"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={40}
                />
              </div>

              <div className="field-group">
                <label htmlFor="input-room-name">Nombre de la sala (opcional)</label>
                <input
                  id="input-room-name"
                  type="text"
                  className="text-input"
                  placeholder="Ej. Noche de juegos"
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  maxLength={60}
                />
              </div>

              <div className="field-row-2">
                <div className="field-group">
                  <label htmlFor="select-rounds">Rondas</label>
                  <select
                    id="select-rounds"
                    className="select-input"
                    value={totalRounds}
                    onChange={(e) => setTotalRounds(Number(e.target.value))}
                  >
                    <option value={5}>5 rondas</option>
                    <option value={10}>10 rondas</option>
                    <option value={15}>15 rondas</option>
                    <option value={20}>20 rondas</option>
                  </select>
                </div>

                <div className="field-group">
                  <label htmlFor="select-difficulty">Anillos</label>
                  <select
                    id="select-difficulty"
                    className="select-input"
                    value={difficulty}
                    onChange={(e) => setDifficulty(e.target.value as DifficultyMode)}
                  >
                    {DIFFICULTY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <button
                type="submit"
                id="btn-create-room"
                className="btn-primary btn-full"
                disabled={busy}
              >
                <span>{busy ? 'Creando sala...' : 'Crear sala y obtener código'}</span>
                <ArrowRight size={17} />
              </button>
            </form>
          ) : (
            <form className="panel-form" onSubmit={handleJoinRoom}>
              <div className="field-group">
                <label htmlFor="input-join-code">Código de sala (6 caracteres)</label>
                <input
                  id="input-join-code"
                  type="text"
                  className="text-input code-input"
                  placeholder="EJ. K7M2P9"
                  value={joinCode}
                  onChange={(e) => setJoinCode(sanitizeRoomCode(e.target.value))}
                  maxLength={6}
                  autoCapitalize="characters"
                  required
                />
              </div>

              <div className="field-group">
                <label htmlFor="input-player-name">Tu nombre en la partida</label>
                <input
                  id="input-player-name"
                  type="text"
                  className="text-input"
                  placeholder="Ej. Mateo"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={40}
                  required={!user || user.isAnonymous}
                />
              </div>

              <button
                type="submit"
                id="btn-join-room"
                className="btn-primary btn-full"
                disabled={busy || joinCode.length < 6}
              >
                <span>{busy ? 'Entrando...' : 'Unirse a la sala'}</span>
                <ArrowRight size={17} />
              </button>
              {(!user || user.isAnonymous) && (
                <div className="host-signin-row">
                  <p className="auth-micro-note">
                    No necesitas cuenta ni iniciar sesión para unirte a una sala.
                  </p>
                  <button
                    type="button"
                    id="btn-host-signin"
                    className="host-signin-link"
                    onClick={() => onEnsureAuth()}
                  >
                    ¿Eres el anfitrión? Inicia sesión con Google para crear una sala
                  </button>
                </div>
              )}
            </form>
          )}
        </div>

        {/* Salas recientes del usuario autenticado */}
        {user && myRooms.length > 0 && (
          <div className="panel-card my-rooms-card">
            <h3 className="subpanel-title">Tus salas activas</h3>
            <ul className="room-list">
              {myRooms.map((r) => (
                <li key={r.code} className="room-list-item">
                  <div className="room-list-info">
                    <strong>{r.name}</strong>
                    <span className="room-list-meta">
                      Código <code>{r.code}</code> · {r.memberIds.length}{' '}
                      {r.memberIds.length === 1 ? 'jugador' : 'jugadores'} ·{' '}
                      {r.status === 'waiting'
                        ? 'En espera'
                        : r.status === 'playing'
                        ? `Ronda ${r.roundIndex}/${r.totalRounds}`
                        : 'Finalizada'}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => onEnterRoom(r.code)}
                  >
                    Entrar
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </aside>
    </main>
  );
};
