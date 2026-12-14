# TChat — configuración Cordova

## Requisitos

- Node.js y npm
- Desde la raíz del proyecto: `npm install`

## Arranque rápido (navegador)

```bash
npm run browser
```

Equivale a `npx cordova run browser`.

Alternativa solo estáticos en `www/`:

```bash
npm run www
```

Tras cambios en `www/` o `config.xml`:

```bash
npm run prepare:browser
# o
npm run prepare
```

## Plataformas

| Plataforma | Estado |
|------------|--------|
| **browser** | Instalada (`cordova-browser@7.0.0`) |
| **android** | Instalada (`cordova-android@15.1.0`) |

### Android / SDK

1. [Android Studio](https://developer.android.com/studio) con SDK Platform **36** y Build-Tools
2. Variables `ANDROID_HOME` (o `ANDROID_SDK_ROOT`) y `JAVA_HOME`
3. Emulador o dispositivo con depuración USB

```bash
npm run android
# o
npm run build:android
```

## Navegación / whitelist

- `config.xml` incluye `allow-navigation` a Kick y Twitch.
- CSP en `index.html` permite `frame-src` a esos orígenes.
- `cordova-plugin-whitelist` está en el proyecto (útil en **browser**).

## Estructura mínima

```
config.xml
package.json
www/index.html
www/js/config.js
www/js/app.js
www/css/index.css
platforms/   (generada)
plugins/     (generada)
```

No inventes un stub de `cordova.js` en `www/`: `cordova prepare` lo copia a `platforms/*/www/`.
