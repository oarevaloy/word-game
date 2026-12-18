# Letra a Letra

Juego multijugador en español inspirado en **Word-A-Round**, diseñado para ordenador y móvil con reconocimiento de voz, 5.000 palabras verificadas y sincronización en tiempo real con **Firebase (Plan Spark · proyecto `words-game-4821`)**.

## Características

- **Tarjetas circulares interactivas:** 3 anillos concéntricos (Exterior Terracota, Medio Turquesa, Interior Ámbar) que cada jugador puede girar arrastrando con el dedo o el ratón.
- **Reconocimiento de voz en español:** Escucha continua con selector de acento (`es-ES`, `es-MX`, `es-CO`, `es-AR`, `es-419`), coincidencia fonética y teclado alternativo.
- **5.000 palabras únicas en español:** 1.149 en el anillo interior (5–6 letras), 2.107 en el medio (7–8 letras) y 1.744 en el exterior (9–11 letras).
- **Multijugador en tiempo real (100% Firebase Spark):** Salas por código de 6 caracteres con enlace de invitación (`?sala=CODIGO`), creación restringida a `osarlo22@gmail.com` y transacciones atómicas en Firestore.

## Despliegue automático con GitHub Actions → Firebase Hosting

El proyecto de Firebase **`words-game-4821`** ya tiene configurados:
- Firestore `(default)` en `us-east1` (gratuito / Spark)
- Reglas de seguridad `firestore.rules` desplegadas
- Inicio de sesión con Google activado para crear salas (`osarlo22@gmail.com`) y acceso anónimo sin cuenta para unirse a salas existentes (activa **Anónimo** en *Firebase Console → Authentication → Sign-in method*).
- Workflows de GitHub Actions en `.github/workflows/firebase-hosting-deploy.yml` (producción en `main`) y `.github/workflows/firebase-hosting-pull-request.yml` (vistas previas en PRs)

### Secretos configurados en GitHub Actions

El repositorio ya tiene configurados los dos secretos necesarios en **Settings → Secrets and variables → Actions**:

- `FIREBASE_SERVICE_ACCOUNT`: cuenta de servicio `github-action-hosting@words-game-4821.iam.gserviceaccount.com` con rol `Firebase Hosting Admin`.
- `VITE_FIREBASE_API_KEY`: clave Web API del proyecto `words-game-4821` (inyectada al compilar).

Cada push a `main` compila y publica automáticamente en **https://words-game-4821.web.app**.

### Conectar tu dominio personalizado (HTTPS gratis)

1. En [Firebase Console → Hosting](https://console.firebase.google.com/project/words-game-4821/hosting), haz clic en **Agregar dominio personalizado** y añade los registros DNS en tu proveedor de dominio.
2. En [Firebase Console → Authentication → Settings → Authorized domains](https://console.firebase.google.com/project/words-game-4821/authentication/settings), añade tu dominio personalizado para que el inicio de sesión con Google funcione en él.

## Desarrollo local

```bash
bun install
bun run dev
```