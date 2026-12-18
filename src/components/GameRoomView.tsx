import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  Crown,
  Flame,
  LogOut,
  Play,
  RotateCw,
  SkipForward,
  Trophy,
  Users,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { getActiveWord, RING_META } from '../data/words';
import {
  advanceRound,
  leaveRoom,
  type PlayerDoc,
  type RoomDoc,
  startGame,
  submitGuess,
  subscribeToPlayers,
  subscribeToRoom,
} from '../services/roomService';
import { WordRingCard } from './WordRingCard';
import {
  playNewCardSound,
  playVictoryFanfare,
  playWinChime,
} from '../utils/sounds';

interface GameRoomViewProps {
  code: string;
  user: User;
  muted: boolean;
  onExit: () => void;
  onError: (msg: string) => void;
}

export const GameRoomView: React.FC<GameRoomViewProps> = ({
  code,
  user,
  muted,
  onExit,
  onError,
}) => {
  const [room, setRoom] = useState<RoomDoc | null>(null);
  const [players, setPlayers] = useState<PlayerDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [actionBusy, setActionBusy] = useState(false);

  const claimingRoundRef = useRef<number | null>(null);
  const leavingRef = useRef(false);
  const prevRoundIndexRef = useRef<number>(0);
  const prevRoundStatusRef = useRef<string>('');
  const prevStatusRef = useRef<string>('');

  useEffect(() => {
    setLoading(true);
    const unsubRoom = subscribeToRoom(
      code,
      (data) => {
        if (leavingRef.current) return;
        setRoom(data);
        setLoading(false);
        if (!data) {
          onError('La sala ya no existe o fue cerrada.');
        }
      },
      () => {
        if (leavingRef.current) return;
        setLoading(false);
        onError('No tienes permiso para ver esta sala o se perdió la conexión.');
      }
    );

    const unsubPlayers = subscribeToPlayers(
      code,
      (list) => {
        if (leavingRef.current) return;
        setPlayers(list);
      },
      () => {}
    );

    return () => {
      unsubRoom();
      unsubPlayers();
    };
  }, [code, onError]);

  const isHost = room?.hostId === user.uid;
  const activeWord = room ? getActiveWord(room.currentCard) : '';
  const activeMeta = room ? RING_META[room.currentCard.activeRing] : RING_META.outer;

  useEffect(() => {
    if (!room) return;

    if (room.status === 'playing' && room.roundIndex !== prevRoundIndexRef.current) {
      claimingRoundRef.current = null;
      if (prevRoundIndexRef.current > 0) {
        playNewCardSound(muted);
      }
      prevRoundIndexRef.current = room.roundIndex;
    }

    if (room.roundStatus === 'won' && prevRoundStatusRef.current !== 'won') {
      playWinChime(muted);
    }

    if (room.status === 'finished' && prevStatusRef.current !== 'finished') {
      playVictoryFanfare(muted);
    }

    prevRoundStatusRef.current = room.roundStatus;
    prevStatusRef.current = room.status;
  }, [room, muted]);

  useEffect(() => {
    if (!room || room.status !== 'playing' || room.roundStatus !== 'active') {
      return;
    }
    const startedMs = room.roundStartedAt?.toMillis?.() ?? Date.now();
    const updateElapsed = () => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - startedMs) / 1000)));
    };
    updateElapsed();
    const id = window.setInterval(updateElapsed, 500);
    return () => window.clearInterval(id);
  }, [room?.status, room?.roundStatus, room?.roundStartedAt]);

  // Auto-avance por el anfitrión tras 3.8 segundos al ganar o saltar una ronda
  useEffect(() => {
    if (!room || !isHost) return;
    if (room.status !== 'playing' || room.roundStatus === 'active') return;
    const timer = window.setTimeout(() => {
      advanceRound(user, code).catch(() => {});
    }, 3800);
    return () => window.clearTimeout(timer);
  }, [room, isHost, user, code]);

  // Mantener la pantalla despierta en móviles durante la partida (ideal en llamadas de WhatsApp)
  useEffect(() => {
    if (room?.status !== 'playing') return;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (!nav.wakeLock) return;

    let active = true;
    let sentinel: { release: () => Promise<void> } | null = null;

    const acquire = async () => {
      try {
        const lock = await nav.wakeLock!.request('screen');
        if (!active) {
          lock.release().catch(() => {});
          return;
        }
        sentinel = lock;
      } catch {
        // Ignorar si el navegador o el ahorro de batería bloquean Wake Lock
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        acquire();
      }
    };

    acquire();
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', handleVisibility);
      sentinel?.release().catch(() => {});
    };
  }, [room?.status]);

  const attemptClaim = useCallback(
    async (alternatives: string[]) => {
      if (!room) return;
      if (room.status !== 'playing' || room.roundStatus !== 'active') return;
      if (claimingRoundRef.current === room.roundIndex) return;

      claimingRoundRef.current = room.roundIndex;
      try {
        const res = await submitGuess(user, code, alternatives);
        if (!res.won && !res.matched) {
          claimingRoundRef.current = null;
        }
      } catch {
        claimingRoundRef.current = null;
      }
    },
    [room, user, code]
  );

  const handleRingSolve = useCallback(() => {
    if (!room || room.status !== 'playing' || room.roundStatus !== 'active') return;
    attemptClaim([activeWord]);
  }, [room, activeWord, attemptClaim]);

  const handleCopyInvite = async () => {
    const shareUrl = `${window.location.origin}/?sala=${code}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2400);
    } catch {
      onError(`Comparte este código con tus amigos: ${code}`);
    }
  };

  const handleStartOrRestart = async () => {
    if (!room) return;
    setActionBusy(true);
    try {
      await startGame(user, code);
      playNewCardSound(muted);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo iniciar la partida.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleLeave = async () => {
    leavingRef.current = true;
    try {
      await leaveRoom(user, code);
    } catch {
      // Ignorar si ya salió
    }
    onExit();
  };

  if (loading) {
    return (
      <main className="centered-state">
        <div className="spinner-ring" aria-hidden="true" />
        <p>Conectando con la sala {code}...</p>
      </main>
    );
  }

  if (!room) {
    return (
      <main className="centered-state">
        <h2>Sala no encontrada</h2>
        <p>Es posible que el anfitrión haya cerrado la partida.</p>
        <button type="button" className="btn-primary" onClick={onExit}>
          Volver al inicio
        </button>
      </main>
    );
  }

  return (
    <main className="room-layout">
      <header className="room-topbar">
        <div className="room-topbar-left">
          <div className="room-code-chip">
            <span className="chip-label">SALA</span>
            <strong className="chip-code">{room.code}</strong>
            <button
              type="button"
              id="btn-copy-invite"
              className="chip-copy-btn"
              onClick={handleCopyInvite}
              title="Copiar enlace de invitación"
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              <span>{copied ? '¡Copiado!' : 'Invitar'}</span>
            </button>
          </div>
          <span className="room-name-label">{room.name}</span>
        </div>

        <div className="room-topbar-right">
          {room.status === 'playing' && (
            <>
              <span className="round-badge">
                Ronda {room.roundIndex}/{room.totalRounds}
              </span>
              <span className="timer-badge">
                <Clock size={14} />
                <span>{elapsedSec}s</span>
              </span>
            </>
          )}
          <button
            type="button"
            id="btn-leave-room"
            className="btn-ghost-sm"
            onClick={handleLeave}
          >
            <LogOut size={15} />
            <span>Salir</span>
          </button>
        </div>
      </header>

      <div className="room-body-grid">
        <section className="room-stage">
          {room.status === 'waiting' && (
            <div className="waiting-card">
              <p className="eyebrow-label">SALA DE ESPERA</p>
              <h1>¡Prepárate para tocar!</h1>
              <p className="waiting-subtitle">
                Comparte el código <strong>{room.code}</strong> o el enlace de invitación para que tus amigos entren desde su móvil u ordenador.
              </p>

              <div className="big-code-box">
                <span className="big-code-value">{room.code}</span>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleCopyInvite}
                >
                  {copied ? <Check size={16} /> : <Copy size={16} />}
                  <span>{copied ? 'Enlace copiado' : 'Copiar enlace de invitación'}</span>
                </button>
              </div>

              <div className="waiting-meta-row">
                <span>
                  <Users size={15} /> {players.length}{' '}
                  {players.length === 1 ? 'jugador listo' : 'jugadores listos'}
                </span>
                <span>·</span>
                <span>{room.totalRounds} rondas</span>
                <span>·</span>
                <span>Modo {room.difficulty}</span>
              </div>

              {isHost ? (
                <button
                  type="button"
                  id="btn-start-game"
                  className="btn-primary btn-lg"
                  disabled={actionBusy}
                  onClick={handleStartOrRestart}
                >
                  <Play size={18} />
                  <span>{actionBusy ? 'Iniciando...' : '¡Empezar partida!'}</span>
                </button>
              ) : (
                <p className="waiting-host-note">
                  Esperando a que <strong>{room.hostName}</strong> inicie la partida...
                </p>
              )}
            </div>
          )}

          {room.status === 'playing' && (
            <>
              <div className="card-status-slot">
                {room.roundStatus === 'won' ? (
                  <div className="round-banner is-won" role="status">
                    <Trophy size={20} className="banner-icon" />
                    <div className="banner-copy">
                      <strong>
                        ¡{room.roundWinnerName} acertó «{room.roundWinWord}»!
                      </strong>
                      <span>
                        +{room.roundWinPoints} pts (
                        {activeMeta.basePoints} base +{' '}
                        {Math.max(0, room.roundWinPoints - activeMeta.basePoints)} rapidez) ·
                        Siguiente tarjeta...
                      </span>
                    </div>
                  </div>
                ) : room.roundStatus === 'skipped' ? (
                  <div className="round-banner is-skipped" role="status">
                    <SkipForward size={20} className="banner-icon" />
                    <div className="banner-copy">
                      <strong>La palabra era «{room.roundWinWord}»</strong>
                      <span>Pasando a la siguiente tarjeta...</span>
                    </div>
                  </div>
                ) : (
                  <div
                    className="ring-instruction-bar"
                    style={{ borderLeftColor: activeMeta.hex }}
                  >
                    <span
                      className="ring-color-dot"
                      style={{ backgroundColor: activeMeta.hex }}
                      aria-hidden="true"
                    />
                    <span className="status-slot-text">
                      <strong>{activeMeta.label}</strong>: toca las 2 primeras letras ·{' '}
                      {activeMeta.basePoints} base +{' '}
                      {Math.max(0, Math.round(50 * Math.max(0, 1 - elapsedSec / 20)))} rapidez
                    </span>
                  </div>
                )}
              </div>

              <WordRingCard
                card={room.currentCard}
                isSolved={room.roundStatus !== 'active'}
                solvedWord={room.roundWinWord || activeWord}
                roundKey={room.roundIndex}
                onRingSolve={handleRingSolve}
              />

              {isHost && room.roundStatus !== 'active' && (
                <div className="host-controls-bar">
                  <button
                    type="button"
                    id="btn-host-next"
                    className="btn-primary"
                    onClick={() => advanceRound(user, code).catch(() => {})}
                  >
                    <Play size={15} />
                    <span>
                      {room.roundIndex >= room.totalRounds
                        ? 'Ver podio final'
                        : 'Siguiente tarjeta ahora'}
                    </span>
                  </button>
                </div>
              )}
            </>
          )}

          {room.status === 'finished' && (
            <div className="podium-card">
              <Trophy size={42} className="podium-trophy-icon" />
              <p className="eyebrow-label">PARTIDA FINALIZADA</p>
              <h1>
                {players[0]
                  ? `¡${players[0].displayName} gana la partida!`
                  : '¡Gran partida!'}
              </h1>
              <p className="waiting-subtitle">
                Clasificación final tras {room.totalRounds} tarjetas.
              </p>

              <ol className="podium-list">
                {players.map((p, idx) => (
                  <li
                    key={p.uid}
                    className={`podium-row ${idx === 0 ? 'is-winner' : ''}`}
                  >
                    <span className="podium-rank">#{idx + 1}</span>
                    <span
                      className="avatar-badge"
                      style={{ backgroundColor: p.avatarColor }}
                    >
                      {p.displayName.charAt(0).toUpperCase()}
                    </span>
                    <div className="podium-player-info">
                      <strong>{p.displayName}</strong>
                      <small>
                        {p.cardsWon} {p.cardsWon === 1 ? 'tarjeta' : 'tarjetas'}
                      </small>
                    </div>
                    <strong className="podium-score">{p.score} pts</strong>
                  </li>
                ))}
              </ol>

              <div className="podium-actions">
                {isHost ? (
                  <button
                    type="button"
                    id="btn-play-again"
                    className="btn-primary btn-lg"
                    disabled={actionBusy}
                    onClick={handleStartOrRestart}
                  >
                    <RotateCw size={17} />
                    <span>Jugar otra partida</span>
                  </button>
                ) : (
                  <p className="waiting-host-note">
                    El anfitrión ({room.hostName}) puede iniciar una revancha.
                  </p>
                )}
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleLeave}
                >
                  Volver al inicio
                </button>
              </div>
            </div>
          )}
        </section>

        <aside className="scoreboard-panel" aria-label="Marcador de jugadores">
          <div className="panel-card">
            <div className="panel-heading">
              <Crown size={18} />
              <h2>Marcador ({players.length})</h2>
            </div>

            <ul className="scoreboard-list">
              {players.map((player, index) => {
                const isMe = player.uid === user.uid;
                const isRoomHost = player.uid === room.hostId;
                return (
                  <li
                    key={player.uid}
                    className={`scoreboard-row ${isMe ? 'is-me' : ''} ${
                      room.roundWinnerId === player.uid ? 'is-round-winner' : ''
                    }`}
                  >
                    <span className="score-pos">{index + 1}</span>
                    <span
                      className="avatar-badge"
                      style={{ backgroundColor: player.avatarColor }}
                    >
                      {player.displayName.charAt(0).toUpperCase()}
                    </span>
                    <div className="score-player-meta">
                      <div className="score-player-name-line">
                        <strong>
                          {player.displayName}
                          {isMe ? ' (Tú)' : ''}
                        </strong>
                        {isRoomHost && (
                          <span className="host-tag">Anfitrión</span>
                        )}
                      </div>
                      <div className="score-player-sub">
                        <span>{player.cardsWon} aciertos</span>
                        {player.streak >= 2 && (
                          <span className="mini-streak">
                            <Flame size={12} /> {player.streak}
                          </span>
                        )}
                      </div>
                    </div>
                    <strong className="score-points">{player.score}</strong>
                  </li>
                );
              })}
            </ul>

            <div className="scoreboard-scoring-note">
              <strong>Puntuación:</strong> Base del anillo (Exterior 100 · Medio 80 · Interior 60) + bono de rapidez de hasta <strong>+50 pts</strong> en los primeros 20 s.
            </div>
          </div>
        </aside>
      </div>
    </main>
  );
};
