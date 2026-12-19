import http from "node:http";
import cors from "cors";
import express from "express";
import { Server } from "socket.io";

export interface PlayerState {
  id: string;
  x: number;
  y: number;
  color: string;
}

export interface ArenaBounds {
  width: number;
  height: number;
  size: number;
}

const PORT = Number(process.env.PORT) || 4000;
const ALLOWED_ORIGINS = (
  process.env.CLIENT_ORIGIN ?? "http://localhost:3000,http://127.0.0.1:3000"
)
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const ARENA: ArenaBounds = {
  width: 800,
  height: 520,
  size: 36,
};

const PLAYER_COLORS = [
  "#38bdf8", // sky
  "#fb7185", // rose
  "#34d399", // emerald
  "#fbbf24", // amber
  "#a78bfa", // violet
  "#fb923c", // orange
  "#22d3ee", // cyan
  "#f472b6", // pink
];

const players = new Map<string, PlayerState>();
let colorIndex = 0;

function pickColor(): string {
  const used = new Set(Array.from(players.values(), (p) => p.color));
  const unused = PLAYER_COLORS.find((c) => !used.has(c));
  if (unused) {
    return unused;
  }
  const color = PLAYER_COLORS[colorIndex % PLAYER_COLORS.length];
  colorIndex += 1;
  return color;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function createSpawnPosition(): { x: number; y: number } {
  const maxX = ARENA.width - ARENA.size;
  const maxY = ARENA.height - ARENA.size;
  const padding = 60;
  return {
    x: Math.round(padding + Math.random() * Math.max(0, maxX - padding * 2)),
    y: Math.round(padding + Math.random() * Math.max(0, maxY - padding * 2)),
  };
}

const app = express();
app.use(cors({ origin: ALLOWED_ORIGINS }));
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    players: players.size,
  });
});

const httpServer = http.createServer(app);

const io = new Server(httpServer, {
  cors: {
    origin: ALLOWED_ORIGINS,
    methods: ["GET", "POST"],
  },
});

io.on("connection", (socket) => {
  const spawn = createSpawnPosition();
  const player: PlayerState = {
    id: socket.id,
    x: spawn.x,
    y: spawn.y,
    color: pickColor(),
  };

  players.set(socket.id, player);
  console.log(`[connect] ${socket.id} (${player.color}) total=${players.size}`);

  socket.emit("players:init", {
    selfId: socket.id,
    players: Array.from(players.values()),
    bounds: ARENA,
  });

  socket.broadcast.emit("player:joined", player);

  socket.on("player:move", (payload: unknown) => {
    const existing = players.get(socket.id);
    if (!existing || typeof payload !== "object" || payload === null) {
      return;
    }

    const { x, y } = payload as { x?: unknown; y?: unknown };
    if (
      typeof x !== "number" ||
      typeof y !== "number" ||
      !Number.isFinite(x) ||
      !Number.isFinite(y)
    ) {
      return;
    }

    const nextX = Math.round(clamp(x, 0, ARENA.width - ARENA.size));
    const nextY = Math.round(clamp(y, 0, ARENA.height - ARENA.size));

    if (nextX === existing.x && nextY === existing.y) {
      return;
    }

    existing.x = nextX;
    existing.y = nextY;

    socket.broadcast.emit("player:moved", {
      id: existing.id,
      x: existing.x,
      y: existing.y,
    });
  });

  socket.on("disconnect", (reason) => {
    players.delete(socket.id);
    socket.broadcast.emit("player:left", { id: socket.id });
    console.log(`[disconnect] ${socket.id} (${reason}) total=${players.size}`);
  });
});

httpServer.listen(PORT, () => {
  console.log(`Socket.io server listening on http://localhost:${PORT}`);
});
