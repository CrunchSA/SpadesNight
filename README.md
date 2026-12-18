# SpadesNight

A real-time multiplayer card game web app for **Spades** and **Euchre**, featuring live webcam/microphone pods, a synchronized soundboard, smart bots, and configurable house rules.

## Features

- **Spades & Euchre:** Full rule engines with persistent, customizable house rules (e.g., Nil / Blind Nil anytime or when trailing by 200+, 10-for-200, Stick the Dealer, Going Alone, Going Under, and Round 2 No Trump).
- **Multiplayer & Bots:** Create or join rooms via room code or invite link, fill open seats with bots, and claim remaining tricks when guaranteed.
- **Video & Audio Pods:** Per-player webcam and microphone controls with camera/mic device selection, true camera release on mute, and player nudges.
- **Shared Soundboard & Table Events:** Synchronized audio/video clips, volume and mute controls, automated hand/trump/nil/bag-out alerts, and a Break Time mode.
- **Desktop & Mobile Views:** Responsive table scaling on desktop and a tabbed Gameplay / Soundboard layout on mobile browsers.

## Project Structure

```text
├── apps/
│   ├── server/          # Fastify HTTP + WebSocket server and bot AI
│   └── web/             # React + Vite + Tailwind CSS client
├── packages/
│   └── shared/          # Shared Spades & Euchre engines, schemas, and types
├── infra/               # Optional backing services (Postgres, Redis, MinIO, LiveKit, Coturn)
└── docker-compose.yml   # Production container setup (server + nginx web)
```

## Local Development

Prerequisites: **Node.js 22+** and **npm**.

```bash
# Install workspace dependencies
npm install

# Build shared package (required before first server run or after shared changes)
npm run build --workspace=@spades-night/shared

# Start backend (port 3001) and frontend (port 5173) in separate terminals
npm run dev:server
npm run dev:web
```

In development, Vite (`http://localhost:5173`) proxies `/api` and `/ws` to the Fastify server on `http://localhost:3001`.

### Useful Scripts

| Command | Description |
| --- | --- |
| `npm run build` | Build `@spades-night/shared`, `@spades-night/server`, and `@spades-night/web` |
| `npm test` | Run Vitest unit tests across workspaces |
| `npm run typecheck` | Run TypeScript typechecking across workspaces |

## Docker Deployment

Build and start the production `server` and `web` (Nginx) containers:

```bash
docker compose up -d --build
```

The app will be available at `http://localhost:8080` (override with `WEB_PORT=80` if desired).

> **Note on Webcam/Microphone over LAN:** Browsers require a secure context (`https://` or `localhost`) for `getUserMedia()`. If players connect from other machines over a LAN IP or domain, put a TLS reverse proxy (such as Caddy or Traefik) in front of the `web` container.
