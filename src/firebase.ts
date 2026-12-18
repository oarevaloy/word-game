import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInAnonymously,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';

const DEFAULT_FIREBASE_CONFIG = {
  authDomain: 'words-game-4821.firebaseapp.com',
  projectId: 'words-game-4821',
  storageBucket: 'words-game-4821.firebasestorage.app',
  messagingSenderId: '984521268399',
  appId: '1:984521268399:web:21a4db721a871a1215485a',
};

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY?.trim() || '',
  authDomain:
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim() || DEFAULT_FIREBASE_CONFIG.authDomain,
  projectId:
    import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim() || DEFAULT_FIREBASE_CONFIG.projectId,
  storageBucket:
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET?.trim() ||
    DEFAULT_FIREBASE_CONFIG.storageBucket,
  messagingSenderId:
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() ||
    DEFAULT_FIREBASE_CONFIG.messagingSenderId,
  appId: import.meta.env.VITE_FIREBASE_APP_ID?.trim() || DEFAULT_FIREBASE_CONFIG.appId,
};

const databaseId = import.meta.env.VITE_FIREBASE_DATABASE_ID?.trim() || '';

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
    firebaseConfig.authDomain &&
    firebaseConfig.projectId &&
    firebaseConfig.appId
);

let app: FirebaseApp | null = null;
let firestoreInstance: Firestore | null = null;
let authInstance: Auth | null = null;

if (isFirebaseConfigured) {
  app = initializeApp(firebaseConfig);
  firestoreInstance = databaseId
    ? getFirestore(app, databaseId)
    : getFirestore(app);
  authInstance = getAuth(app);
}

export const db = firestoreInstance as Firestore;
export const auth = authInstance as Auth;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: { providerId?: string | null; email?: string | null }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const u = auth?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: u?.uid,
      email: u?.email,
      emailVerified: u?.emailVerified,
      isAnonymous: u?.isAnonymous,
      tenantId: u?.tenantId,
      providerInfo:
        u?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function getStandaloneUrl(): string {
  const url = new URL(window.location.href);
  if (url.hostname === '127.0.0.1') {
    url.hostname = 'localhost';
  }
  return url.toString();
}

export function isEmbeddedIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export interface SignInResult {
  user: User | null;
  needsExternalBrowser: boolean;
  errorMessage: string | null;
}

export async function signInWithGoogle(): Promise<SignInResult> {
  if (!isFirebaseConfigured || !auth) {
    return {
      user: null,
      needsExternalBrowser: false,
      errorMessage: 'Falta configurar las variables VITE_FIREBASE_* en .env.',
    };
  }

  const standaloneUrl = new URL(window.location.href);
  if (standaloneUrl.hostname === '127.0.0.1') {
    standaloneUrl.hostname = 'localhost';
    window.location.replace(standaloneUrl.toString());
    return { user: null, needsExternalBrowser: false, errorMessage: null };
  }

  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const result = await signInWithPopup(auth, provider);
    return { user: result.user, needsExternalBrowser: false, errorMessage: null };
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';

    const popupProblem =
      code === 'auth/popup-blocked' ||
      code === 'auth/popup-closed-by-user' ||
      code === 'auth/cancelled-popup-request' ||
      code === 'auth/unauthorized-domain';

    let message = 'No se pudo iniciar sesión con Google. Inténtalo de nuevo.';
    if (code === 'auth/popup-blocked') {
      message = 'El navegador bloqueó la ventana de acceso. Ábrelo en una pestaña independiente.';
    } else if (code === 'auth/popup-closed-by-user') {
      message = 'Cerraste la ventana de inicio de sesión antes de terminar.';
    } else if (code === 'auth/unauthorized-domain') {
      message =
        'Este dominio aún no está autorizado en Firebase Auth (Authentication -> Settings -> Authorized domains).';
    }

    return {
      user: null,
      needsExternalBrowser: popupProblem || isEmbeddedIframe(),
      errorMessage: message,
    };
  }
}

export async function ensureAnonymousSignIn(): Promise<{
  user: User | null;
  errorMessage: string | null;
}> {
  if (!isFirebaseConfigured || !auth) {
    return {
      user: null,
      errorMessage: 'Falta configurar las variables VITE_FIREBASE_* en .env.',
    };
  }

  if (auth.currentUser) {
    return { user: auth.currentUser, errorMessage: null };
  }

  try {
    const result = await signInAnonymously(auth);
    return { user: result.user, errorMessage: null };
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (
      code === 'auth/admin-restricted-operation' ||
      code === 'auth/operation-not-allowed'
    ) {
      return {
        user: null,
        errorMessage:
          'Activa el proveedor «Anónimo» en Firebase Console → Authentication → Sign-in method para permitir jugadores sin cuenta.',
      };
    }
    return {
      user: null,
      errorMessage: 'No pudimos conectarte a la sala. Inténtalo de nuevo.',
    };
  }
}

export async function signOutUser(): Promise<void> {
  if (!auth) return;
  await signOut(auth);
}
