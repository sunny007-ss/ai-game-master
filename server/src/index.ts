import crypto from "node:crypto";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cors from "cors";
import dotenv from "dotenv";
import express from "express";
import { Server } from "socket.io";
import {
  askGameMaster,
  generateNewScenario,
  getActiveModelName,
} from "./aiMaster.js";
import {
  ARENA,
  createInitialScenario,
  toPublicGameState,
  type NarrationEntry,
  type PlayerState,
  type ServerScenarioState,
} from "./gameState.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env") });

const PORT = Number(process.env.PORT) || 4000;
const ALLOWED_ORIGINS = (
  process.env.CLIENT_ORIGIN ?? "http://localhost:3000,http://127.0.0.1:3000"
)
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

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

const MAX_LOG_ENTRIES = 50;
const MAX_RECENT_TITLES = 6;
const players = new Map<string, PlayerState>();
let scenarioState: ServerScenarioState = createInitialScenario();
const recentTitles: string[] = [scenarioState.title];
let colorIndex = 0;
let aiInFlight = false;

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

function shortId(id: string): string {
  return id.slice(0, 4);
}

function createSpawnPosition(): { x: number; y: number } {
  const baseX = ARENA.width / 2 - ARENA.size / 2;
  const baseY = 390;
  const jitterX = (Math.random() - 0.5) * 140;
  const jitterY = (Math.random() - 0.5) * 60;
  return {
    x: Math.round(clamp(baseX + jitterX, 280, ARENA.width - 260)),
    y: Math.round(clamp(baseY + jitterY, 260, ARENA.height - ARENA.size - 28)),
  };
}

function repositionAllPlayers(): PlayerState[] {
  const list = Array.from(players.values());
  const spacing = 54;
  const startX = ARENA.width / 2 - ((list.length - 1) * spacing) / 2 - ARENA.size / 2;

  list.forEach((player, idx) => {
    player.x = Math.round(clamp(startX + idx * spacing, 260, ARENA.width - 260));
    player.y = Math.round(clamp(395 + (idx % 2 === 0 ? -12 : 12), 280, ARENA.height - ARENA.size - 28));
  });

  return list;
}

function isValidTargetName(targetName: string): boolean {
  if (targetName === scenarioState.exitDoor.name) {
    return true;
  }
  return scenarioState.objects.some((obj) => obj.name === targetName);
}

function appendLog(entry: NarrationEntry): void {
  scenarioState.narrationLog.push(entry);
  if (scenarioState.narrationLog.length > MAX_LOG_ENTRIES) {
    scenarioState.narrationLog = scenarioState.narrationLog.slice(-MAX_LOG_ENTRIES);
  }
}

const app = express();
app.use(cors({ origin: ALLOWED_ORIGINS }));
app.use(express.json());

app.get("/", (_req, res) => {
  res.json({
    service: "AI Game Master Socket.io Server",
    status: "ok",
    clientUrl: ALLOWED_ORIGINS[0] ?? "http://localhost:3000",
    endpoints: ["/health", "/state"],
    title: scenarioState.title,
    players: players.size,
    model: getActiveModelName(),
  });
});

app.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    title: scenarioState.title,
    players: players.size,
    model: getActiveModelName(),
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    doorUnlocked: scenarioState.doorUnlocked,
    inventoryCount: scenarioState.inventory.length,
  });
});

// Public state endpoint — secrets are strictly stripped
app.get("/state", (_req, res) => {
  res.json(toPublicGameState(scenarioState));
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
    gameState: toPublicGameState(scenarioState),
    model: getActiveModelName(),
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

  socket.on("playerAction", async (payload: unknown) => {
    if (typeof payload !== "object" || payload === null) {
      return;
    }

    const { playerId, targetName, message } = payload as {
      playerId?: unknown;
      targetName?: unknown;
      message?: unknown;
    };

    const resolvedPlayerId =
      typeof playerId === "string" && playerId.trim().length > 0
        ? playerId.trim()
        : socket.id;
    const cleanTarget = typeof targetName === "string" ? targetName.trim() : "";
    const cleanMessage = typeof message === "string" ? message.trim().slice(0, 400) : "";

    if (!cleanTarget || !isValidTargetName(cleanTarget)) {
      socket.emit("action:error", {
        error: "Invalid interaction target.",
      });
      return;
    }

    if (!cleanMessage) {
      socket.emit("action:error", {
        error: "Type an action or question before sending.",
      });
      return;
    }

    if (aiInFlight) {
      socket.emit("action:error", {
        error: "The AI Game Master is already thinking. Wait a moment.",
      });
      return;
    }

    const playerLabel = `#${shortId(resolvedPlayerId)}`;
    aiInFlight = true;
    io.emit("action:processing", {
      active: true,
      kind: "action",
      playerId: resolvedPlayerId,
      playerLabel,
      targetName: cleanTarget,
    });

    try {
      const result = await askGameMaster({
        gameState: scenarioState,
        playerId: resolvedPlayerId,
        playerLabel,
        targetName: cleanTarget,
        message: cleanMessage,
      });

      if (result.unlockedItem) {
        const exists = scenarioState.inventory.some(
          (item) => item.toLowerCase() === result.unlockedItem!.toLowerCase()
        );
        if (!exists) {
          scenarioState.inventory.push(result.unlockedItem);
        }
      }

      scenarioState.doorUnlocked = scenarioState.doorUnlocked || result.doorUnlocked;
      scenarioState.npcMood = result.npcMood;

      appendLog({
        id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        playerId: resolvedPlayerId,
        playerLabel,
        targetName: cleanTarget,
        message: cleanMessage,
        narration: result.narration,
        unlockedItem: result.unlockedItem,
        doorUnlocked: scenarioState.doorUnlocked,
        npcMood: result.npcMood,
      });

      console.log(
        `[ai] ${playerLabel} -> ${cleanTarget}: "${cleanMessage}" | item=${result.unlockedItem ?? "none"} door=${scenarioState.doorUnlocked} mood=${result.npcMood}`
      );

      io.emit("gameStateUpdate", toPublicGameState(scenarioState));
    } catch (err) {
      const errMessage =
        err instanceof Error ? err.message : "Failed to reach AI Game Master.";
      console.error("[ai error]", errMessage);

      appendLog({
        id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        playerId: resolvedPlayerId,
        playerLabel: "SYSTEM",
        targetName: cleanTarget,
        message: cleanMessage,
        narration: `Comms static interrupted the Game Master: ${errMessage}`,
        unlockedItem: null,
        doorUnlocked: scenarioState.doorUnlocked,
        npcMood: scenarioState.npcMood,
      });

      io.emit("gameStateUpdate", toPublicGameState(scenarioState));
      socket.emit("action:error", { error: errMessage });
    } finally {
      aiInFlight = false;
      io.emit("action:processing", {
        active: false,
        kind: null,
        playerId: null,
        playerLabel: null,
        targetName: null,
      });
    }
  });

  socket.on("resetGame", async () => {
    if (aiInFlight) {
      socket.emit("action:error", {
        error: "Wait for the AI Game Master to finish before starting a new mystery.",
      });
      return;
    }

    const playerLabel = `#${shortId(socket.id)}`;
    aiInFlight = true;
    io.emit("action:processing", {
      active: true,
      kind: "scenario",
      playerId: socket.id,
      playerLabel,
      targetName: "New Mystery",
    });

    try {
      const nextScenario = await generateNewScenario(recentTitles);
      scenarioState = nextScenario;
      recentTitles.push(nextScenario.title);
      if (recentTitles.length > MAX_RECENT_TITLES) {
        recentTitles.shift();
      }

      const resetPlayers = repositionAllPlayers();
      console.log(
        `[resetGame] by ${playerLabel} -> "${scenarioState.title}" (${scenarioState.themeAccent}) | objects=${scenarioState.objects.map((o) => o.name).join(", ")}`
      );

      io.emit("players:reset", resetPlayers);
      io.emit("gameStateUpdate", toPublicGameState(scenarioState));
    } catch (err) {
      const errMessage =
        err instanceof Error ? err.message : "Failed to generate a new mystery.";
      console.error("[resetGame error]", errMessage);
      socket.emit("action:error", {
        error: `Could not generate a new mystery: ${errMessage}`,
      });
    } finally {
      aiInFlight = false;
      io.emit("action:processing", {
        active: false,
        kind: null,
        playerId: null,
        playerLabel: null,
        targetName: null,
      });
    }
  });

  socket.on("disconnect", (reason) => {
    players.delete(socket.id);
    socket.broadcast.emit("player:left", { id: socket.id });
    console.log(`[disconnect] ${socket.id} (${reason}) total=${players.size}`);
  });
});

httpServer.listen(PORT, () => {
  console.log(`Socket.io server listening on http://localhost:${PORT}`);
  console.log(
    `Scenario: "${scenarioState.title}" | Gemini model: ${getActiveModelName()} | API key configured: ${Boolean(
      process.env.GEMINI_API_KEY?.trim()
    )}`
  );
});
