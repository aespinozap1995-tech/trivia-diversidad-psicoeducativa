# Trivia diversidad psicoeducativa

Trivia en vivo para la asignatura Didactica ante la Diversidad y el Modelo de Intervencion Psicoeducativa.

## Funciones

- Pantalla docente con creacion de sala y codigo QR.
- Participantes desde celular.
- Seleccion de trivia por unidad o todas las unidades.
- Banco inicial de preguntas en `preguntas.json`.
- CRUD de preguntas preparado para Supabase.
- Ranking final.

## Render

Crear como **Web Service**:

- Build Command: `npm install`
- Start Command: `npm start`

Variables recomendadas:

- `NODE_ENV=production`
- `SUPABASE_URL=https://...supabase.co`
- `SUPABASE_SERVICE_ROLE_KEY=...` como secreto en Render
- `SUPABASE_QUESTIONS_TABLE=questions`
- `ADMIN_KEY=...` opcional. Si se configura, el servidor exigira header `x-admin-key` para crear, editar y eliminar preguntas.

## Supabase

1. Abra Supabase SQL Editor.
2. Ejecute `supabase_schema.sql`.
3. Inserte preguntas iniciales o deje que la app use `preguntas.json` hasta cargar datos.

No exponga `SUPABASE_SERVICE_ROLE_KEY` en frontend ni en GitHub. Debe ir solo como variable secreta en Render.
