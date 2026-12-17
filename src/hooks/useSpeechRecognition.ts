import { useCallback, useEffect, useRef, useState } from 'react';

export type SpanishDialect = 'es-ES' | 'es-MX' | 'es-CO' | 'es-AR' | 'es-419';

export const SPANISH_DIALECTS: { code: SpanishDialect; label: string }[] = [
  { code: 'es-ES', label: 'España (ES)' },
  { code: 'es-MX', label: 'México (MX)' },
  { code: 'es-CO', label: 'Colombia (CO)' },
  { code: 'es-AR', label: 'Argentina (AR)' },
  { code: 'es-419', label: 'Latinoamérica' },
];

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onsoundstart: (() => void) | null;
  onspeechstart: (() => void) | null;
  onspeechend: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function detectDefaultDialect(): SpanishDialect {
  if (typeof navigator === 'undefined') return 'es-ES';
  const lang = (navigator.language || '').toLowerCase();
  if (lang.includes('mx')) return 'es-MX';
  if (lang.includes('co')) return 'es-CO';
  if (lang.includes('ar')) return 'es-AR';
  if (lang.startsWith('es-') && !lang.includes('es-es')) return 'es-419';
  return 'es-ES';
}

interface UseSpeechRecognitionOptions {
  onTranscript: (alternatives: string[], isFinal: boolean) => void;
  enabled?: boolean;
}

export function useSpeechRecognition({
  onTranscript,
  enabled = true,
}: UseSpeechRecognitionOptions) {
  const [isSupported] = useState(() => getSpeechRecognitionCtor() !== null);
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [lastHeard, setLastHeard] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [dialect, setDialect] = useState<SpanishDialect>(detectDefaultDialect);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const wantListeningRef = useRef(false);
  const restartTimerRef = useRef<number | null>(null);
  const onTranscriptRef = useRef(onTranscript);
  const dialectRef = useRef(dialect);

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);

  useEffect(() => {
    dialectRef.current = dialect;
  }, [dialect]);

  const clearRestartTimer = () => {
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  };

  const stop = useCallback(() => {
    wantListeningRef.current = false;
    clearRestartTimer();
    setIsListening(false);
    setIsSpeaking(false);
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // Ignorar si ya estaba detenido
      }
      recognitionRef.current = null;
    }
  }, []);

  const startInternal = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setError('Tu navegador no admite reconocimiento de voz. Usa el campo de texto abajo.');
      return;
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.abort();
      } catch {
        // Ignorar
      }
      recognitionRef.current = null;
    }

    const rec = new Ctor();
    rec.lang = dialectRef.current;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 5;

    rec.onstart = () => {
      setIsListening(true);
      setError(null);
    };

    rec.onsoundstart = () => setIsSpeaking(true);
    rec.onspeechstart = () => setIsSpeaking(true);
    rec.onspeechend = () => setIsSpeaking(false);

    rec.onresult = (event: SpeechRecognitionEventLike) => {
      setIsSpeaking(true);
      const alternatives: string[] = [];
      let latestDisplay = '';
      let isFinal = false;

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        if (res.isFinal) isFinal = true;
        for (let alt = 0; alt < res.length; alt++) {
          const text = res[alt]?.transcript?.trim();
          if (text) {
            alternatives.push(text);
            if (alt === 0) latestDisplay = text;
          }
        }
      }

      if (latestDisplay) {
        setLastHeard(latestDisplay);
      }
      if (alternatives.length > 0) {
        onTranscriptRef.current(alternatives, isFinal);
      }
    };

    rec.onerror = (event: SpeechRecognitionErrorEventLike) => {
      setIsSpeaking(false);
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        wantListeningRef.current = false;
        setIsListening(false);
        setError('Permiso de micrófono denegado. Actívalo en tu navegador o escribe la palabra.');
      } else if (event.error === 'audio-capture') {
        wantListeningRef.current = false;
        setIsListening(false);
        setError('No se detectó ningún micrófono disponible.');
      } else if (event.error === 'network') {
        setError('Error de red en el reconocimiento de voz. Reintentando...');
      } else if (event.error !== 'no-speech' && event.error !== 'aborted') {
        setError('No se pudo escuchar correctamente. Intenta de nuevo.');
      }
    };

    rec.onend = () => {
      setIsSpeaking(false);
      recognitionRef.current = null;
      if (wantListeningRef.current) {
        clearRestartTimer();
        restartTimerRef.current = window.setTimeout(() => {
          if (wantListeningRef.current) {
            startInternal();
          }
        }, 220);
      } else {
        setIsListening(false);
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      // Si se llamó dos veces muy rápido, reintentar en breve
      clearRestartTimer();
      restartTimerRef.current = window.setTimeout(() => {
        if (wantListeningRef.current) startInternal();
      }, 300);
    }
  }, []);

  const start = useCallback(() => {
    if (!enabled) return;
    setError(null);
    wantListeningRef.current = true;
    startInternal();
  }, [enabled, startInternal]);

  const toggle = useCallback(() => {
    if (wantListeningRef.current) {
      stop();
    } else {
      start();
    }
  }, [start, stop]);

  // Reiniciar si el usuario cambia el acento mientras está escuchando
  useEffect(() => {
    if (wantListeningRef.current) {
      startInternal();
    }
  }, [dialect, startInternal]);

  // Detener si se deshabilita o al desmontar
  useEffect(() => {
    if (!enabled && wantListeningRef.current) {
      stop();
    }
  }, [enabled, stop]);

  useEffect(() => {
    return () => {
      stop();
    };
  }, [stop]);

  return {
    isSupported,
    isListening,
    isSpeaking,
    lastHeard,
    error,
    dialect,
    setDialect,
    start,
    stop,
    toggle,
    clearLastHeard: () => setLastHeard(''),
  };
}
