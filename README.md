# Diagnóstico macroeconómico de Argentina (metodología FMI MDSx)

Tablero estático: `index.html` + `app.js` + `data.js`. En línea: https://diagnostico-macro-argentina.netlify.app

- `build_data.py` descarga las series oficiales (BCRA API v4 y planilla ITCRM; INDEC, Ministerio de Economía y Secretaría de Trabajo vía datos.gob.ar; Secretaría de Finanzas; recaudación ARCA) y genera `data.js`.
- Vista local: `python -m http.server 8765` en esta carpeta y abrir http://localhost:8765.
- Actualizar a mano: `python build_data.py --refresh`.

## Actualización automática diaria

`.github/workflows/actualizar.yml` corre todos los días a las 9:00 (hora de Argentina):
descarga los datos, controla que `data.js` tenga un tamaño razonable, publica en Netlify y guarda `data.js` en el repositorio.
Si una fuente oficial falla, no se publica nada y el sitio conserva la última versión buena; GitHub avisa por correo.

Puesta en marcha (una sola vez):

1. Crear un repositorio vacío en GitHub (por ejemplo `diagnostico-macro-argentina`) y subir esta carpeta:
   ```
   git remote add origin https://github.com/USUARIO/diagnostico-macro-argentina.git
   git push -u origin main
   ```
2. En Netlify: User settings → Applications → Personal access tokens → New access token.
3. En GitHub: Settings del repositorio → Secrets and variables → Actions → New repository secret,
   nombre `NETLIFY_AUTH_TOKEN`, valor: el token del paso 2.
4. En la pestaña Actions del repositorio, abrir "Actualizar datos y publicar" y tocar "Run workflow" para probarlo.
