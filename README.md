# AI Game Master

Real-time multiplayer 2D canvas monorepo with a Next.js App Router + Tailwind CSS client and a Node.js + Express + Socket.io server.

## Structure

- `/client` — Next.js (App Router, TypeScript, Tailwind CSS) frontend with a 2D `<canvas>` where you move a colored square using `WASD` keys and see other connected tabs in real time.
- `/server` — Node.js + Express + Socket.io backend that tracks connected players, validates/clamps coordinates, and broadcasts movement events.

## Getting Started

1. Install dependencies from the repo root:

   ```bash
   npm install
   ```

2. Run both client and server in development mode:

   ```bash
   npm run dev
   ```

   - Client: `http://localhost:3000`
   - Server: `http://localhost:4000` (health check at `/health`)

3. Open `http://localhost:3000` in **two browser tabs** and move with `W`, `A`, `S`, `D` — both tabs update in real time.

## Environment Variables (Optional)

- **Server (`/server/.env`)**
  - `PORT` (default: `4000`)
  - `CLIENT_ORIGIN` (default: `http://localhost:3000,http://127.0.0.1:3000`)
- **Client (`/client/.env.local`)**
  - `NEXT_PUBLIC_SERVER_URL` (default: `http://localhost:4000`)

## Scripts

- `npm run dev` — Start both server and client in watch mode
- `npm run dev:server` — Start only the Socket.io server
- `npm run dev:client` — Start only the Next.js client
- `npm run build` — Build both workspaces
- `npm run typecheck` — Type-check both workspaces
- `npm run start` — Start both workspaces from their production builds
