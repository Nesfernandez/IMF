# Diagnóstico macroeconómico de Argentina (metodología FMI MDSx)

Tablero estático: `index.html` + `app.js` + `data.js`. En línea: https://diagnostico-macro-argentina.netlify.app

- `build_data.py` descarga las series oficiales (BCRA API v4 y planilla ITCRM; INDEC, Ministerio de Economía y Secretaría de Trabajo vía datos.gob.ar; Secretaría de Finanzas; recaudación ARCA) y genera `data.js`.
- Vista local: `python -m http.server 8765` en esta carpeta y abrir http://localhost:8765.
- Actualizar a mano: `python build_data.py --refresh`.

## Actualización automática diaria

Netlify construye el sitio desde este repositorio (`netlify.toml`): corre `build_data.py --refresh`, controla el tamaño de `data.js` y publica la carpeta `dist`.
`.github/workflows/actualizar.yml` le pide a Netlify una construcción nueva todos los días a las 9:00 (hora de Argentina) mediante un *build hook*, un enlace que no vence.
Si una fuente oficial falla, la construcción falla y el sitio conserva la última versión buena.

Puesta en marcha (una sola vez):

1. Netlify → proyecto `diagnostico-macro-argentina` → Project configuration → Build & deploy → Link repository → GitHub → `Nesfernandez/IMF`, rama `main`. La configuración de build se toma de `netlify.toml`.
2. En la misma sección, Build hooks → Add build hook (nombre "diario", rama `main`) y copiar el enlace.
3. GitHub → Settings → Secrets and variables → Actions → New repository secret: nombre `NETLIFY_BUILD_HOOK`, valor: el enlace del paso 2.
4. Pestaña Actions → "Actualizar datos y publicar" → Run workflow, para probarlo.
