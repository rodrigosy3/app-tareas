# App Tareas (Monorepo + PostgreSQL + MCP)

Aplicación simple de lista de tareas por **día**, **semana**, **mes** y **año**, lista para desplegar en **Railway** con **PostgreSQL** y un servidor **MCP** sin autenticación OAuth.

## Estructura

- `apps/api`: Backend Express + TypeScript + PostgreSQL (`pg`) + Endpoints MCP (`/mcp` y `/docs`).
- `apps/web`: Frontend React + Vite + TypeScript.

## Despliegue en Railway

1. Sube este proyecto a un repositorio de GitHub.
2. En Railway, crea un nuevo proyecto desde el repositorio.
3. Agrega un servicio **PostgreSQL** en el mismo proyecto de Railway.
4. Railway inyectará automáticamente `DATABASE_URL`.
5. Build command: `npm run build`
6. Start command: `npm run start`

## Endpoints MCP

- `GET /docs`: Documentación de capacidades MCP para modelos de IA (herramientas, parámetros y ejemplos).
- `POST /mcp` (y `GET /mcp` para info básica): Endpoint JSON-RPC 2.0 compatible con MCP (`initialize`, `tools/list`, `tools/call`) sin OAuth.
