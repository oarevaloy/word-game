import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw, RotateCw } from 'lucide-react';
import { getActiveWord, RING_META, type RingId, toRingLetters, type WordCard } from '../data/words';

interface WordRingCardProps {
  card: WordCard;
  isSolved: boolean;
  solvedWord?: string;
  roundKey?: number | string;
  onRingSolve?: () => void;
  onWrongTap?: () => void;
}

const CENTER = 210;
const SVG_SIZE = 420;
const MIN_TAP_RADIUS = 40;
const MAX_TAP_RADIUS = 206;
const DRAG_THRESHOLD_PX = 16;
const FAST_TAP_MAX_MS = 220;
const FAST_TAP_MAX_PX = 26;
const WRONG_TAP_COOLDOWN_MS = 3000;

interface RingSpec {
  id: RingId;
  radius: number;
  bandWidth: number;
  fontSize: number;
  word: string;
  offset: number;
  fill: string;
  mutedFill: string;
  textColor: string;
}

export const WordRingCard: React.FC<WordRingCardProps> = ({
  card,
  isSolved,
  solvedWord,
  roundKey,
  onRingSolve,
  onWrongTap,
}) => {
  const [rotation, setRotation] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [pressedIdx, setPressedIdx] = useState<number | null>(null);
  const [firstTapIdx, setFirstTapIdx] = useState<number | null>(null);
  const [wrongPair, setWrongPair] = useState<[number, number] | null>(null);
  const [solvedPair, setSolvedPair] = useState<[number, number] | null>(null);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [cooldownSec, setCooldownSec] = useState(0);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const wrongTimerRef = useRef<number | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number | null;
    moved: boolean;
    startTime: number;
    startX: number;
    startY: number;
    maxDist: number;
    startAngle: number;
    startRotation: number;
    tappedIdx: number | null;
  }>({
    active: false,
    pointerId: null,
    moved: false,
    startTime: 0,
    startX: 0,
    startY: 0,
    maxDist: 0,
    startAngle: 0,
    startRotation: 0,
    tappedIdx: null,
  });

  const canTapRing = Boolean(onRingSolve) && !isSolved;
  const activeLettersCount = toRingLetters(getActiveWord(card)).length;

  useEffect(() => {
    setPressedIdx(null);
    setFirstTapIdx(null);
    setWrongPair(null);
    setSolvedPair(null);
    setCooldownUntil(0);
    setCooldownSec(0);
    if (wrongTimerRef.current !== null) {
      window.clearTimeout(wrongTimerRef.current);
      wrongTimerRef.current = null;
    }
  }, [card.outerWord, card.middleWord, card.innerWord, card.activeRing, roundKey]);

  useEffect(() => {
    if (isSolved) {
      setPressedIdx(null);
      setFirstTapIdx(null);
      setWrongPair(null);
    }
  }, [isSolved]);

  useEffect(() => {
    if (cooldownUntil <= Date.now()) {
      setCooldownSec(0);
      return;
    }
    const tick = () => {
      const remaining = cooldownUntil - Date.now();
      if (remaining <= 0) {
        setCooldownSec(0);
        setCooldownUntil(0);
      } else {
        setCooldownSec(Math.ceil(remaining / 1000));
      }
    };
    tick();
    const id = window.setInterval(tick, 200);
    return () => window.clearInterval(id);
  }, [cooldownUntil]);

  useEffect(() => {
    return () => {
      if (wrongTimerRef.current !== null) {
        window.clearTimeout(wrongTimerRef.current);
      }
    };
  }, []);

  const rings: RingSpec[] = [
    {
      id: 'outer',
      radius: 166,
      bandWidth: 44,
      fontSize: 22,
      word: card.outerWord,
      offset: card.outerOffset,
      fill: '#C8432B',
      mutedFill: '#E9CFC9',
      textColor: '#FFFDF9',
    },
    {
      id: 'middle',
      radius: 118,
      bandWidth: 42,
      fontSize: 21,
      word: card.middleWord,
      offset: card.middleOffset,
      fill: '#176B78',
      mutedFill: '#CBE0E3',
      textColor: '#FFFDF9',
    },
    {
      id: 'inner',
      radius: 72,
      bandWidth: 38,
      fontSize: 19,
      word: card.innerWord,
      offset: card.innerOffset,
      fill: '#B87A0B',
      mutedFill: '#EBDCC0',
      textColor: '#FFFDF9',
    },
  ];

  const activeRingSpec = rings.find((r) => r.id === card.activeRing) ?? rings[0];
  const activeMeta = RING_META[card.activeRing];

  const getPointerPolar = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { radius: 0, angleDeg: 0 };
    const rect = svg.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return { radius: 0, angleDeg: 0 };
    const svgX = ((clientX - rect.left) / rect.width) * SVG_SIZE;
    const svgY = ((clientY - rect.top) / rect.height) * SVG_SIZE;
    const dx = svgX - CENTER;
    const dy = svgY - CENTER;
    return {
      radius: Math.hypot(dx, dy),
      angleDeg: (Math.atan2(dy, dx) * 180) / Math.PI,
    };
  };

  /**
   * Mapea cualquier toque sobre la zona de anillos (sin zonas muertas) al sector
   * angular más cercano del anillo activo, compensando la rotación actual.
   */
  const resolveLetterIndexFromPoint = (clientX: number, clientY: number): number | null => {
    if (!canTapRing) return null;
    const { radius, angleDeg } = getPointerPolar(clientX, clientY);
    if (radius < MIN_TAP_RADIUS || radius > MAX_TAP_RADIUS) return null;

    const count = activeLettersCount;
    if (count <= 0) return null;

    const cardDeg = angleDeg - rotation;
    const relDeg = (((cardDeg + 90) % 360) + 360) % 360;
    const step = 360 / count;
    const slot = Math.round(relDeg / step) % count;
    return (((slot - activeRingSpec.offset) % count) + count) % count;
  };

  const handleLetterTap = (idx: number) => {
    if (!canTapRing || cooldownSec > 0 || solvedPair) return;

    if (firstTapIdx === null) {
      setFirstTapIdx(idx);
      setWrongPair(null);
      return;
    }

    if (firstTapIdx === idx) {
      setFirstTapIdx(null);
      return;
    }

    const expectedNext = (firstTapIdx + 1) % activeLettersCount;
    if (idx === expectedNext) {
      if (firstTapIdx === 0) {
        setSolvedPair([0, 1]);
        setFirstTapIdx(null);
        setWrongPair(null);
        onRingSolve?.();
      } else {
        setWrongPair([firstTapIdx, idx]);
        setFirstTapIdx(null);
        const until = Date.now() + WRONG_TAP_COOLDOWN_MS;
        setCooldownUntil(until);
        setCooldownSec(Math.ceil(WRONG_TAP_COOLDOWN_MS / 1000));
        onWrongTap?.();
        if (wrongTimerRef.current !== null) {
          window.clearTimeout(wrongTimerRef.current);
        }
        wrongTimerRef.current = window.setTimeout(() => {
          setWrongPair(null);
          wrongTimerRef.current = null;
        }, 700);
      }
      return;
    }

    // Si toca una letra no contigua, cambiamos la 1.ª selección sin penalizar
    setFirstTapIdx(idx);
    setWrongPair(null);
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const { angleDeg } = getPointerPolar(e.clientX, e.clientY);
    const tappedIdx = resolveLetterIndexFromPoint(e.clientX, e.clientY);

    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      moved: false,
      startTime: performance.now(),
      startX: e.clientX,
      startY: e.clientY,
      maxDist: 0,
      startAngle: angleDeg,
      startRotation: rotation,
      tappedIdx,
    };

    if (tappedIdx !== null && canTapRing && cooldownSec === 0 && !solvedPair) {
      setPressedIdx(tappedIdx);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const state = dragStateRef.current;
    if (!state.active || state.pointerId !== e.pointerId) return;

    const dist = Math.hypot(e.clientX - state.startX, e.clientY - state.startY);
    if (dist > state.maxDist) {
      state.maxDist = dist;
    }

    if (!state.moved) {
      if (dist < DRAG_THRESHOLD_PX) return;
      state.moved = true;
      const { angleDeg } = getPointerPolar(e.clientX, e.clientY);
      state.startAngle = angleDeg;
      state.startRotation = rotation;
      setPressedIdx(null);
      setIsDragging(true);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignorar si el navegador no soporta captura tardía
      }
    }

    const { angleDeg } = getPointerPolar(e.clientX, e.clientY);
    const delta = angleDeg - state.startAngle;
    setRotation(state.startRotation + delta);
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const state = dragStateRef.current;
    if (!state.active || state.pointerId !== e.pointerId) return;

    const elapsed = performance.now() - state.startTime;
    const isTap =
      !state.moved || (elapsed <= FAST_TAP_MAX_MS && state.maxDist <= FAST_TAP_MAX_PX);
    const tappedIdx =
      state.tappedIdx ?? resolveLetterIndexFromPoint(e.clientX, e.clientY);

    dragStateRef.current.active = false;
    dragStateRef.current.pointerId = null;
    setPressedIdx(null);
    setIsDragging(false);

    if (isTap && tappedIdx !== null) {
      if (state.moved) {
        // Restaurar cualquier micro-giro accidental de un toque rápido
        setRotation(state.startRotation);
      }
      handleLetterTap(tappedIdx);
    }
  };

  const handlePointerCancel = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragStateRef.current.pointerId !== e.pointerId) return;
    dragStateRef.current.active = false;
    dragStateRef.current.pointerId = null;
    setPressedIdx(null);
    setIsDragging(false);
  };

  const tapStatusClass = isSolved
    ? 'is-solved'
    : cooldownSec > 0
      ? 'is-cooldown'
      : firstTapIdx !== null
        ? 'is-selecting'
        : '';

  const tapStatusText = isSolved
    ? '¡Ronda completada!'
    : cooldownSec > 0
      ? `Ese no es el inicio · Espera ${cooldownSec}s...`
      : firstTapIdx !== null
        ? '1.ª letra marcada · Toca la siguiente en sentido horario'
        : 'Toca la 1.ª y 2.ª letra en el anillo para responder';

  return (
    <div className="ring-card-wrapper">
      <div className={`ring-card-stage ${wrongPair ? 'is-wrong-shake' : ''}`}>
        <svg
          ref={svgRef}
          viewBox="0 0 420 420"
          className={`ring-card-svg ${canTapRing ? 'is-tappable' : ''}`}
          role="img"
          aria-label={`Tarjeta circular de Letra a Letra. Busca la palabra en el ${activeMeta.label} (${activeMeta.colorName}).`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
        >
          <defs>
            <filter id="cardDrop" x="-10%" y="-10%" width="120%" height="120%">
              <feDropShadow dx="0" dy="8" stdDeviation="10" floodColor="#2C2318" floodOpacity="0.14" />
            </filter>
          </defs>

          {/* Disco base de cartón grueso */}
          <circle
            cx={CENTER}
            cy={CENTER}
            r="202"
            fill="#FFFDF9"
            stroke="#E3D9C8"
            strokeWidth="2.5"
            filter="url(#cardDrop)"
          />
          <circle
            cx={CENTER}
            cy={CENTER}
            r="194"
            fill="none"
            stroke="#EFE7D8"
            strokeWidth="1.5"
          />

          {/* Grupo giratorio con los 3 anillos concéntricos */}
          <g
            style={{
              transform: `rotate(${rotation}deg)`,
              transformOrigin: `${CENTER}px ${CENTER}px`,
              transition: isDragging ? 'none' : 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
            {rings.map((ring) => {
              const isActive = ring.id === card.activeRing;
              const letters = toRingLetters(ring.word);
              const count = letters.length;
              const nextExpectedIdx =
                isActive && firstTapIdx !== null ? (firstTapIdx + 1) % count : null;

              return (
                <g key={ring.id} opacity={isActive ? 1 : 0.42}>
                  {/* Banda circular del anillo */}
                  <circle
                    cx={CENTER}
                    cy={CENTER}
                    r={ring.radius}
                    fill="none"
                    stroke={isActive ? ring.fill : ring.mutedFill}
                    strokeWidth={ring.bandWidth}
                  />

                  {/* Separador sutil entre anillos */}
                  <circle
                    cx={CENTER}
                    cy={CENTER}
                    r={ring.radius + ring.bandWidth / 2}
                    fill="none"
                    stroke="#FFFDF9"
                    strokeWidth="2"
                  />

                  {/* Letras equidistantes en sentido horario */}
                  {letters.map((letter, idx) => {
                    const slot = (idx + ring.offset) % count;
                    const angleDeg = (slot / count) * 360 - 90;
                    const angleRad = (angleDeg * Math.PI) / 180;
                    const x = CENTER + ring.radius * Math.cos(angleRad);
                    const y = CENTER + ring.radius * Math.sin(angleRad);
                    const isStart = idx === 0 && isActive && isSolved;
                    const isPressed = isActive && pressedIdx === idx;
                    const isSelectedFirst = isActive && firstTapIdx === idx;
                    const isNextCandidate = isActive && nextExpectedIdx === idx;
                    const isWrongHit =
                      isActive &&
                      wrongPair !== null &&
                      (wrongPair[0] === idx || wrongPair[1] === idx);
                    const isSolvedHit =
                      isActive &&
                      solvedPair !== null &&
                      (solvedPair[0] === idx || solvedPair[1] === idx);

                    const letterFill = isWrongHit || isSolvedHit
                      ? '#FFFDF9'
                      : isSelectedFirst || isStart
                        ? '#1F1C18'
                        : isActive
                          ? ring.textColor
                          : '#4A4238';

                    return (
                      <g
                        key={`${ring.id}-${idx}`}
                        transform={`translate(${x}, ${y}) rotate(${angleDeg + 90})`}
                        className={
                          isActive && canTapRing && cooldownSec === 0
                            ? 'ring-letter-tappable'
                            : undefined
                        }
                      >
                        {isPressed && !isSelectedFirst && !isWrongHit && !isSolvedHit && (
                          <circle
                            cx="0"
                            cy="0"
                            r={ring.fontSize * 0.84}
                            fill="rgba(255, 253, 249, 0.28)"
                          />
                        )}
                        {isNextCandidate && !isWrongHit && !isSolvedHit && (
                          <circle
                            cx="0"
                            cy="0"
                            r={ring.fontSize * 0.78}
                            fill="rgba(255, 253, 249, 0.18)"
                            stroke="#FFFDF9"
                            strokeWidth="1.8"
                            strokeDasharray="3.5 3"
                          />
                        )}
                        {isSelectedFirst && !isWrongHit && !isSolvedHit && (
                          <>
                            <circle
                              cx="0"
                              cy="0"
                              r={ring.fontSize * 0.92}
                              fill="none"
                              stroke="#FFFDF9"
                              strokeWidth="1.8"
                              opacity="0.75"
                            />
                            <circle
                              cx="0"
                              cy="0"
                              r={ring.fontSize * 0.76}
                              fill="#FFFDF9"
                              stroke="#1F1C18"
                              strokeWidth="2.4"
                            />
                          </>
                        )}
                        {isWrongHit && (
                          <circle
                            cx="0"
                            cy="0"
                            r={ring.fontSize * 0.78}
                            fill="#B42318"
                            stroke="#FFFDF9"
                            strokeWidth="2.2"
                          />
                        )}
                        {isSolvedHit && (
                          <circle
                            cx="0"
                            cy="0"
                            r={ring.fontSize * 0.78}
                            fill="#1E7F4B"
                            stroke="#FFFDF9"
                            strokeWidth="2.2"
                          />
                        )}
                        {isStart && !isSelectedFirst && !isSolvedHit && !isWrongHit && (
                          <circle
                            cx="0"
                            cy="0"
                            r={ring.fontSize * 0.74}
                            fill="#FFFDF9"
                            stroke="#1F1C18"
                            strokeWidth="2.2"
                          />
                        )}
                        <text
                          x="0"
                          y="1"
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize={ring.fontSize}
                          fontWeight="800"
                          fontFamily="'Outfit', sans-serif"
                          fill={letterFill}
                          style={{ userSelect: 'none', pointerEvents: 'none' }}
                        >
                          {letter}
                        </text>
                      </g>
                    );
                  })}
                </g>
              );
            })}
          </g>

          {/* Centro indicador del anillo activo */}
          <circle
            cx={CENTER}
            cy={CENTER}
            r="46"
            fill="#FFFDF9"
            stroke="#E5DAC8"
            strokeWidth="2"
          />
          <circle
            cx={CENTER}
            cy={CENTER}
            r="38"
            fill={activeMeta.hex}
          />
          {isSolved && solvedWord ? (
            <>
              <text
                x={CENTER}
                y={CENTER - 6}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize="9"
                fontWeight="700"
                letterSpacing="0.08em"
                fill="#FFFDF9"
                opacity="0.88"
                fontFamily="'Outfit', sans-serif"
              >
                PALABRA
              </text>
              <text
                x={CENTER}
                y={CENTER + 10}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={solvedWord.length > 9 ? '9.5' : '11'}
                fontWeight="800"
                fill="#FFFDF9"
                fontFamily="'Outfit', sans-serif"
              >
                {solvedWord}
              </text>
            </>
          ) : (
            <>
              <text
                x={CENTER}
                y={CENTER - 7}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize="9"
                fontWeight="600"
                letterSpacing="0.1em"
                fill="#FFFDF9"
                opacity="0.88"
                fontFamily="'Outfit', sans-serif"
              >
                ANILLO
              </text>
              <text
                x={CENTER}
                y={CENTER + 8}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize="12"
                fontWeight="800"
                letterSpacing="0.05em"
                fill="#FFFDF9"
                fontFamily="'Outfit', sans-serif"
              >
                {activeMeta.shortLabel.toUpperCase()}
              </text>
            </>
          )}
        </svg>
      </div>

      {onRingSolve && (
        <div
          className={`ring-tap-status ${tapStatusClass}`}
          role="status"
          aria-live="polite"
        >
          <span>{tapStatusText}</span>
        </div>
      )}

      <div className="ring-card-controls">
        <button
          type="button"
          id="btn-rotate-left"
          className="btn-ghost-sm"
          onClick={() => setRotation((r) => r - 45)}
          aria-label="Girar tarjeta a la izquierda"
        >
          <RotateCcw size={15} />
          <span>Girar -45°</span>
        </button>
        <span className="ring-drag-hint">Arrastra para girar · Toca para marcar</span>
        <button
          type="button"
          id="btn-rotate-right"
          className="btn-ghost-sm"
          onClick={() => setRotation((r) => r + 45)}
          aria-label="Girar tarjeta a la derecha"
        >
          <span>Girar +45°</span>
          <RotateCw size={15} />
        </button>
      </div>
    </div>
  );
};
