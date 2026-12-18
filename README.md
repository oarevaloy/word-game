# Letra a Letra

Juego multijugador en español inspirado en **Word-A-Round**, diseñado para ordenador y móvil con reconocimiento de voz, 5.000 palabras verificadas y sincronización en tiempo real con **Firebase (Plan Spark)**.

## Características

- **Tarjetas circulares interactivas:** 3 anillos concéntricos (Exterior Terracota, Medio Turquesa, Interior Ámbar) que cada jugador puede girar arrastrando con el dedo o el ratón.
- **Reconocimiento de voz en español:** Escucha continua con selector de acento (`es-ES`, `es-MX`, `es-CO`, `es-AR`, `es-419`), coincidencia fonética y teclado alternativo.
- **5.000 palabras únicas en español:** 1.149 en el anillo interior (5–6 letras), 2.107 en el medio (7–8 letras) y 1.744 en el exterior (9–11 letras).
- **Multijugador en tiempo real (100% Firebase Spark):** Salas por código de 6 caracteres con enlace de invitación (`?sala=CODIGO`), creación restringida a `osarlo22@gmail.com` y transacciones atómicas en Firestore.

## Despliegue en Firebase Hosting (Plan Spark gratis + dominio propio)

### 1. Crear o elegir tu proyecto de Firebase (Plan Spark)

En [Firebase Console](https://console.firebase.google.com/):
1. Crea un proyecto (o usa uno existente en el plan gratuito **Spark**).
2. Activa **Authentication → Sign-in method → Google**.
3. Activa **Firestore Database** en modo producción (base de datos `(default)`).
4. En **Configuración del proyecto → Tus apps**, registra una **App Web** y copia sus credenciales.

### 2. Configurar variables de entorno locales

```bash
cp .env.example .env
```

Rellena en `.env` los valores de tu App Web (`VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`). Deja `VITE_FIREBASE_DATABASE_ID` vacío para usar `(default)`.

### 3. Instalar, compilar y desplegar con Firebase CLI

```bash
npm install
npm run build

# Inicia sesión y vincula tu proyecto de Firebase
firebase login
firebase use --add

# Despliega el sitio estático y las reglas de Firestore
firebase deploy --only hosting,firestore:rules
```

### 4. Conectar tu dominio personalizado (HTTPS gratis)

1. En **Firebase Console → Hosting → Agregar dominio personalizado**, introduce tu dominio y añade los registros DNS que te indique Firebase.
2. En **Firebase Console → Authentication → Settings → Authorized domains**, añade tu dominio personalizado para que el inicio de sesión con Google funcione correctamente.