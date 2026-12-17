import React, { useRef, useState } from 'react';
import { RotateCcw, RotateCw } from 'lucide-react';
import { RING_META, type RingId, toRingLetters, type WordCard } from '../data/words';

interface WordRingCardProps {
  card: WordCard;
  showStartLetter: boolean;
  isSolved: boolean;
  solvedWord?: string;
}

const CENTER = 210;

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
  showStartLetter,
  isSolved,
  solvedWord,
}) => {
  const [rotation, setRotation] = useState(0);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    startAngle: number;
    startRotation: number;
  }>({ active: false, startAngle: 0, startRotation: 0 });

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

  const activeMeta = RING_META[card.activeRing];

  const getPointerAngle = (clientX: number, clientY: number): number => {
    const svg = svgRef.current;
    if (!svg) return 0;
    const rect = svg.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    return (Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI;
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      startAngle: getPointerAngle(e.clientX, e.clientY),
      startRotation: rotation,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragStateRef.current.active) return;
    const currentAngle = getPointerAngle(e.clientX, e.clientY);
    const delta = currentAngle - dragStateRef.current.startAngle;
    setRotation(dragStateRef.current.startRotation + delta);
  };

  const handlePointerUp = () => {
    dragStateRef.current.active = false;
  };

  return (
    <div className="ring-card-wrapper">
      <div className="ring-card-stage">
        <svg
          ref={svgRef}
          viewBox="0 0 420 420"
          className="ring-card-svg"
          role="img"
          aria-label={`Tarjeta circular de Letra a Letra. Busca la palabra en el ${activeMeta.label} (${activeMeta.colorName}).`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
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
              transition: dragStateRef.current.active ? 'none' : 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
            {rings.map((ring) => {
              const isActive = ring.id === card.activeRing;
              const letters = toRingLetters(ring.word);
              const count = letters.length;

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
                    const isStart = idx === 0 && isActive && (showStartLetter || isSolved);

                    return (
                      <g
                        key={`${ring.id}-${idx}`}
                        transform={`translate(${x}, ${y}) rotate(${angleDeg + 90})`}
                      >
                        {isStart && (
                          <circle
                            cx="0"
                            cy="0"
                            r={ring.fontSize * 0.72}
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
                          fill={isStart ? '#1F1C18' : isActive ? ring.textColor : '#4A4238'}
                          style={{ userSelect: 'none' }}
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
        <span className="ring-drag-hint">Arrastra la tarjeta para girarla</span>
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
