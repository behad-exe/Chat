# Chat

Kick (popout) + Twitch (chat en vivo) en una sola página.

## GitHub Pages

La web estática está en `www/`. El workflow `.github/workflows/pages.yml` la publica en cada push a `main`.

### 1. Crear el repo y subir

```bash
git init
git add .
git commit -m "Chat web para GitHub Pages"
git branch -M main
git remote add origin https://github.com/TU_USUARIO/TU_REPO.git
git push -u origin main
```

### 2. Activar Pages

En GitHub → **Settings** → **Pages**:

1. **Source:** GitHub Actions
2. Tras el primer push, espera el workflow **Deploy GitHub Pages**
3. La URL será: `https://TU_USUARIO.github.io/TU_REPO/`

### 3. Probar en local

```bash
npm start
```

Abre `http://localhost:8080`.

## Qué hace

| Panel  | Fuente                                      |
|--------|---------------------------------------------|
| Kick   | iframe popout `kick.com/popout/g-ppy/chat`  |
| Twitch | IRC en vivo canal `g_ppy1` (sin historial)  |

Canales: edita `www/js/config.js`.

## APK Android (opcional)

```bash
npx cordova build android
```

El APK queda en `platforms/android/app/build/outputs/apk/debug/`.
