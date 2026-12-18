import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  ExternalLink,
  LogIn,
  LogOut,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  auth,
  ensureAnonymousSignIn,
  getStandaloneUrl,
  isEmbeddedIframe,
  isFirebaseConfigured,
  signInWithGoogle,
  signOutUser,
} from './firebase';
import { sanitizeRoomCode } from './services/roomService';
import { LobbyView } from './components/LobbyView';
import { GameRoomView } from './components/GameRoomView';

function getRoomCodeFromUrl(): string {
  const params = new URLSearchParams(window.location.search);
  return sanitizeRoomCode(params.get('sala') || '');
}

export const App: React.FC = () => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(!isFirebaseConfigured);
  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(null);
  const [initialInviteCode] = useState<string>(() => getRoomCodeFromUrl());
  const [muted, setMuted] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(
    isFirebaseConfigured
      ? null
      : 'Configura tus variables VITE_FIREBASE_* en el archivo .env para conectar tu proyecto de Firebase.'
  );
  const [showExternalAuthLink, setShowExternalAuthLink] = useState(false);

  // Normalizar 127.0.0.1 a localhost para que Firebase Auth funcione correctamente
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.hostname === '127.0.0.1') {
      url.hostname = 'localhost';
      window.location.replace(url.toString());
      return;
    }
    if (isEmbeddedIframe()) {
      setShowExternalAuthLink(true);
    }
  }, []);

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) return;
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
      if (!u) {
        setActiveRoomCode(null);
      }
    });
    return () => unsub();
  }, []);

  const handleSignIn = useCallback(async (): Promise<User | null> => {
    if (!isFirebaseConfigured || !auth) {
      setBannerError(
        'Configura tus variables VITE_FIREBASE_* en .env antes de iniciar sesión.'
      );
      return null;
    }
    if (auth.currentUser && !auth.currentUser.isAnonymous) {
      return auth.currentUser;
    }
    const res = await signInWithGoogle();
    if (res.needsExternalBrowser) {
      setShowExternalAuthLink(true);
    }
    if (res.errorMessage) {
      setBannerError(res.errorMessage);
    }
    return res.user;
  }, []);

  const handleAnonymousSignIn = useCallback(async (): Promise<User | null> => {
    const res = await ensureAnonymousSignIn();
    if (res.errorMessage) {
      setBannerError(res.errorMessage);
    }
    return res.user;
  }, []);

  const handleEnterRoom = useCallback((code: string) => {
    setBannerError(null);
    setActiveRoomCode(code);
    const url = new URL(window.location.href);
    url.searchParams.set('sala', code);
    window.history.replaceState({}, '', url.toString());
  }, []);

  const handleExitRoom = useCallback(() => {
    setActiveRoomCode(null);
    const url = new URL(window.location.href);
    url.searchParams.delete('sala');
    window.history.replaceState({}, '', url.toString());
  }, []);

  const isGoogleUser = Boolean(user && !user.isAnonymous);

  return (
    <div className="app-shell">
      <header className="site-header">
        <button
          type="button"
          className="brand-button"
          onClick={handleExitRoom}
          aria-label="Letra a Letra — Ir al inicio"
        >
          <span className="brand-emblem" aria-hidden="true">
            <span className="emblem-ring r1" />
            <span className="emblem-ring r2" />
            <span className="emblem-ring r3" />
          </span>
          <span className="brand-name">Letra a Letra</span>
        </button>

        <div className="header-actions">
          <button
            type="button"
            id="btn-toggle-sound"
            className="icon-btn"
            onClick={() => setMuted((m) => !m)}
            aria-label={muted ? 'Activar sonidos' : 'Silenciar sonidos'}
            title={muted ? 'Activar sonidos' : 'Silenciar sonidos'}
          >
            {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>

          {authReady &&
            (isGoogleUser && user ? (
              <div className="user-pill">
                <span className="user-pill-name">
                  {user.displayName || 'Anfitrión'}
                </span>
                <button
                  type="button"
                  id="btn-sign-out"
                  className="btn-ghost-sm"
                  onClick={() => signOutUser()}
                >
                  <LogOut size={15} />
                  <span>Salir</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                id="btn-sign-in"
                className="btn-secondary"
                onClick={handleSignIn}
              >
                <LogIn size={16} />
                <span>Acceso anfitrión</span>
              </button>
            ))}
        </div>
      </header>

      {(bannerError || (showExternalAuthLink && !isGoogleUser)) && (
        <div className="toast-layer">
          {bannerError ? (
            <div className="alert-banner" role="alert">
              <span>{bannerError}</span>
              {showExternalAuthLink && (
                <a
                  href={getStandaloneUrl()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="alert-link"
                >
                  <span>Abrir en el navegador para iniciar sesión</span>
                  <ExternalLink size={14} />
                </a>
              )}
              <button
                type="button"
                className="alert-close"
                onClick={() => setBannerError(null)}
                aria-label="Cerrar aviso"
              >
                <X size={16} />
              </button>
            </div>
          ) : (
            <div className="info-banner">
              <span>
                ¿Ves esta vista incrustada? Para iniciar sesión con Google ábrela en una pestaña nueva:
              </span>
              <a
                href={getStandaloneUrl()}
                target="_blank"
                rel="noopener noreferrer"
                className="alert-link"
              >
                <span>Open in Browser to Sign In</span>
                <ExternalLink size={14} />
              </a>
            </div>
          )}
        </div>
      )}

      {activeRoomCode && user ? (
        <GameRoomView
          code={activeRoomCode}
          user={user}
          muted={muted}
          onExit={handleExitRoom}
          onError={(msg) => setBannerError(msg)}
        />
      ) : (
        <LobbyView
          user={user}
          initialRoomCode={initialInviteCode}
          onEnsureAuth={handleSignIn}
          onEnsureAnonymous={handleAnonymousSignIn}
          onEnterRoom={handleEnterRoom}
          onError={(msg) => setBannerError(msg)}
        />
      )}
    </div>
  );
};
