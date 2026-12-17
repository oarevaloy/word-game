import React, { useState } from 'react';
import { Keyboard, Mic, MicOff, Send } from 'lucide-react';
import {
  SPANISH_DIALECTS,
  type SpanishDialect,
} from '../hooks/useSpeechRecognition';

interface VoiceDockProps {
  isSupported: boolean;
  isListening: boolean;
  isSpeaking: boolean;
  lastHeard: string;
  error: string | null;
  dialect: SpanishDialect;
  onDialectChange: (d: SpanishDialect) => void;
  onToggleMic: () => void;
  onTextSubmit: (guess: string) => void;
  disabled?: boolean;
  feedbackText?: string | null;
}

export const VoiceDock: React.FC<VoiceDockProps> = ({
  isSupported,
  isListening,
  isSpeaking,
  lastHeard,
  error,
  dialect,
  onDialectChange,
  onToggleMic,
  onTextSubmit,
  disabled = false,
  feedbackText = null,
}) => {
  const [showKeyboard, setShowKeyboard] = useState(!isSupported);
  const [typedGuess, setTypedGuess] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = typedGuess.trim();
    if (!cleaned || disabled) return;
    onTextSubmit(cleaned);
    setTypedGuess('');
  };

  return (
    <div className="voice-dock">
      <div className="voice-dock-main">
        {isSupported ? (
          <button
            type="button"
            id="btn-toggle-mic"
            className={`mic-hero-btn ${isListening ? 'is-listening' : ''} ${
              isSpeaking ? 'is-speaking' : ''
            }`}
            onClick={onToggleMic}
            disabled={disabled}
          >
            <span className="mic-pulse-ring" aria-hidden="true" />
            <span className="mic-icon-wrap">
              {isListening ? <Mic size={24} /> : <MicOff size={24} />}
            </span>
            <span className="mic-btn-copy">
              <strong>
                {isListening
                  ? isSpeaking
                    ? 'Escuchando tu voz...'
                    : 'Micrófono activo — ¡Di la palabra!'
                  : 'Activar micrófono para gritar'}
              </strong>
              <small>
                {isListening
                  ? 'Pronuncia la palabra en voz alta en cuanto la veas'
                  : 'Toca aquí y di la palabra antes que los demás'}
              </small>
            </span>
          </button>
        ) : (
          <div className="voice-unsupported-note">
            Este navegador no ofrece dictado por voz. Escribe tu respuesta abajo (en Chrome, Edge o Safari podrás usar el micrófono).
          </div>
        )}

        <div className="voice-toolbar">
          {isSupported && (
            <label className="dialect-select-wrap" htmlFor="select-dialect">
              <span>Acento:</span>
              <select
                id="select-dialect"
                value={dialect}
                onChange={(e) => onDialectChange(e.target.value as SpanishDialect)}
                className="dialect-select"
              >
                {SPANISH_DIALECTS.map((d) => (
                  <option key={d.code} value={d.code}>
                    {d.label}
                  </option>
                ))}
              </select>
            </label>
          )}

          <button
            type="button"
            id="btn-toggle-keyboard"
            className="btn-ghost-sm"
            onClick={() => setShowKeyboard((s) => !s)}
          >
            <Keyboard size={15} />
            <span>{showKeyboard ? 'Ocultar teclado' : 'Escribir palabra'}</span>
          </button>
        </div>
      </div>

      {/* Transcripción en vivo o error (altura fija para evitar saltos) */}
      <div className="voice-status-strip" aria-live="polite">
        {error ? (
          <span className="voice-error-text">{error}</span>
        ) : feedbackText ? (
          <span className="voice-feedback-text">{feedbackText}</span>
        ) : lastHeard ? (
          <span className="voice-heard-text">
            Escuchado: <strong>«{lastHeard}»</strong>
          </span>
        ) : (
          <span className="voice-heard-text is-idle">
            {isListening
              ? 'Escuchando... pronuncia la palabra con claridad.'
              : 'Activa el micrófono o escribe la palabra para responder.'}
          </span>
        )}
      </div>

      {showKeyboard && (
        <form className="voice-text-form" onSubmit={handleSubmit}>
          <input
            id="input-text-guess"
            type="text"
            className="text-input"
            placeholder="Escribe la palabra del anillo activo..."
            value={typedGuess}
            onChange={(e) => setTypedGuess(e.target.value)}
            maxLength={30}
            disabled={disabled}
            autoComplete="off"
          />
          <button
            type="submit"
            id="btn-submit-guess"
            className="btn-primary"
            disabled={disabled || !typedGuess.trim()}
          >
            <Send size={16} />
            <span>Enviar</span>
          </button>
        </form>
      )}
    </div>
  );
};
