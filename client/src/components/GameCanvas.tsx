"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import type {
  ActionProcessingState,
  ArenaBounds,
  GameState,
  InteractableTarget,
  PlayerState,
} from "@/types/game";

interface InitPayload {
  selfId: string;
  players: PlayerState[];
  bounds: ArenaBounds;
  gameState: GameState;
  model?: string;
}

interface MovePayload {
  id: string;
  x: number;
  y: number;
}

type ConnectionStatus = "connecting" | "connected" | "disconnected";

const DEFAULT_BOUNDS: ArenaBounds = {
  width: 800,
  height: 520,
  size: 36,
};

const MOVE_SPEED = 280; // px per second
const INTERACTION_RADIUS = 96;
const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL ?? "http://localhost:4000";

const KEY_CODES = new Set(["KeyW", "KeyA", "KeyS", "KeyD"]);

const QUICK_PROMPTS: Record<string, string[]> = {
  "Research Terminal": [
    "Inspect the latest lockdown logs",
    "Check who triggered the seal",
    "Scan for emergency override notes",
  ],
  "Suspect Dr. Vance": [
    "What happened when the lockdown started?",
    "Are you hiding something about the breach?",
    "How do we get the Exit Door open?",
  ],
  "Locked Safe": [
    "Examine the keypad closely",
    "Check for fingerprints on the dial",
    "Test the latch and listen for clues",
  ],
  "Exit Door": [
    "Test the blast door seal",
    "Check what the card reader expects",
  ],
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function shortId(id: string): string {
  return id.slice(0, 4);
}

function isTypingInField(): boolean {
  const el = document.activeElement;
  if (!el) return false;
  const tag = el.tagName.toLowerCase();
  return tag === "input" || tag === "textarea" || (el as HTMLElement).isContentEditable;
}

function getMoodColor(mood: string): string {
  const lower = mood.toLowerCase();
  if (
    lower.includes("coop") ||
    lower.includes("reliev") ||
    lower.includes("help") ||
    lower.includes("calm") ||
    lower.includes("trust")
  ) {
    return "#34d399"; // emerald
  }
  if (
    lower.includes("hostil") ||
    lower.includes("angry") ||
    lower.includes("defens") ||
    lower.includes("alarm") ||
    lower.includes("panic")
  ) {
    return "#fb7185"; // rose
  }
  if (
    lower.includes("anx") ||
    lower.includes("nerv") ||
    lower.includes("confess") ||
    lower.includes("guilt") ||
    lower.includes("shaken")
  ) {
    return "#fbbf24"; // amber
  }
  return "#94a3b8"; // slate
}

function findNearestTarget(
  player: PlayerState | undefined,
  bounds: ArenaBounds,
  gameState: GameState | null
): InteractableTarget | null {
  if (!player || !gameState) {
    return null;
  }
  const px = player.x + bounds.size / 2;
  const py = player.y + bounds.size / 2;

  const candidates: InteractableTarget[] = [
    ...gameState.objects.map((o) => ({
      id: o.id,
      name: o.name,
      x: o.x,
      y: o.y,
      description: o.description,
    })),
    {
      id: gameState.exitDoor.id,
      name: gameState.exitDoor.name,
      x: gameState.exitDoor.x,
      y: gameState.exitDoor.y + 18,
      description: gameState.doorUnlocked
        ? "Containment seal disengaged. The path out is open!"
        : "Sealed blast door. Requires the Master Exit Keycard.",
      isDoor: true,
    },
  ];

  let nearest: InteractableTarget | null = null;
  let nearestDist = INTERACTION_RADIUS;

  for (const candidate of candidates) {
    const dist = Math.hypot(px - candidate.x, py - candidate.y);
    if (dist <= nearestDist) {
      nearestDist = dist;
      nearest = candidate;
    }
  }

  return nearest;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export default function GameCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const playersRef = useRef<Map<string, PlayerState>>(new Map());
  const selfIdRef = useRef<string | null>(null);
  const boundsRef = useRef<ArenaBounds>(DEFAULT_BOUNDS);
  const gameStateRef = useRef<GameState | null>(null);
  const pressedKeysRef = useRef<Set<string>>(new Set());
  const lastSentRef = useRef<{ x: number; y: number } | null>(null);
  const nearestTargetRef = useRef<InteractableTarget | null>(null);
  const processingRef = useRef<ActionProcessingState>({
    active: false,
    playerId: null,
    playerLabel: null,
    targetName: null,
  });
  const inputRef = useRef<HTMLInputElement | null>(null);
  const logEndRef = useRef<HTMLDivElement | null>(null);

  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const [playerList, setPlayerList] = useState<PlayerState[]>([]);
  const [selfId, setSelfId] = useState<string | null>(null);
  const [activeKeys, setActiveKeys] = useState<string[]>([]);
  const [gameState, setGameState] = useState<GameState | null>(null);
  const [aiModel, setAiModel] = useState<string>("gemini-3.5-flash-lite");
  const [nearestTarget, setNearestTarget] = useState<InteractableTarget | null>(null);
  const [selectedTargetName, setSelectedTargetName] = useState<string | null>(null);
  const [messageInput, setMessageInput] = useState("");
  const [processing, setProcessing] = useState<ActionProcessingState>({
    active: false,
    playerId: null,
    playerLabel: null,
    targetName: null,
  });
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [gameState?.narrationLog.length, processing.active]);

  useEffect(() => {
    const syncPlayerList = () => {
      setPlayerList(Array.from(playersRef.current.values()));
    };

    const socket = io(SERVER_URL, {
      transports: ["websocket", "polling"],
    });
    socketRef.current = socket;

    socket.on("connect", () => {
      setStatus("connected");
    });

    socket.on("disconnect", () => {
      setStatus("disconnected");
    });

    socket.on("connect_error", () => {
      setStatus("disconnected");
    });

    socket.on("players:init", (payload: InitPayload) => {
      boundsRef.current = payload.bounds;
      selfIdRef.current = payload.selfId;
      setSelfId(payload.selfId);

      gameStateRef.current = payload.gameState;
      setGameState(payload.gameState);
      if (payload.model) {
        setAiModel(payload.model);
      }

      const nextMap = new Map<string, PlayerState>();
      for (const player of payload.players) {
        nextMap.set(player.id, { ...player });
      }
      playersRef.current = nextMap;

      const me = nextMap.get(payload.selfId);
      lastSentRef.current = me ? { x: Math.round(me.x), y: Math.round(me.y) } : null;

      syncPlayerList();
    });

    socket.on("gameStateUpdate", (nextState: GameState) => {
      gameStateRef.current = nextState;
      setGameState(nextState);
      setActionError(null);
    });

    socket.on("action:processing", (state: ActionProcessingState) => {
      processingRef.current = state;
      setProcessing(state);
    });

    socket.on("action:error", (payload: { error?: string }) => {
      setActionError(payload.error ?? "Could not complete that action.");
    });

    socket.on("player:joined", (player: PlayerState) => {
      playersRef.current.set(player.id, { ...player });
      syncPlayerList();
    });

    socket.on("player:moved", (payload: MovePayload) => {
      const target = playersRef.current.get(payload.id);
      if (!target || payload.id === selfIdRef.current) {
        return;
      }
      target.x = payload.x;
      target.y = payload.y;
      syncPlayerList();
    });

    socket.on("player:left", (payload: { id: string }) => {
      playersRef.current.delete(payload.id);
      syncPlayerList();
    });

    const clearKeys = () => {
      if (pressedKeysRef.current.size > 0) {
        pressedKeysRef.current.clear();
        setActiveKeys([]);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (isTypingInField()) {
        if (event.key === "Escape") {
          (document.activeElement as HTMLElement | null)?.blur();
        }
        return;
      }

      if (event.code === "KeyE") {
        const currentNearest = nearestTargetRef.current;
        if (currentNearest) {
          event.preventDefault();
          clearKeys();
          setSelectedTargetName(currentNearest.name);
          setActionError(null);
          window.requestAnimationFrame(() => {
            inputRef.current?.focus();
          });
        }
        return;
      }

      if (!KEY_CODES.has(event.code)) {
        return;
      }
      if (!pressedKeysRef.current.has(event.code)) {
        pressedKeysRef.current.add(event.code);
        setActiveKeys(Array.from(pressedKeysRef.current));
      }
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      if (!KEY_CODES.has(event.code)) {
        return;
      }
      if (pressedKeysRef.current.delete(event.code)) {
        setActiveKeys(Array.from(pressedKeysRef.current));
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        clearKeys();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", clearKeys);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    let rafId = 0;
    let lastTime = performance.now();

    const drawGrid = (ctx: CanvasRenderingContext2D, width: number, height: number) => {
      const step = 40;
      ctx.strokeStyle = "rgba(148, 163, 184, 0.065)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = step; x < width; x += step) {
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, height);
      }
      for (let y = step; y < height; y += step) {
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(width, y + 0.5);
      }
      ctx.stroke();
    };

    const drawLabWalls = (ctx: CanvasRenderingContext2D, width: number, height: number) => {
      ctx.strokeStyle = "rgba(56, 189, 248, 0.25)";
      ctx.lineWidth = 4;
      ctx.strokeRect(2, 2, width - 4, height - 4);

      // Subtle floor zone markings
      ctx.strokeStyle = "rgba(148, 163, 184, 0.12)";
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 1;
      ctx.strokeRect(48, 70, width - 96, height - 104);
      ctx.setLineDash([]);

      // Room watermark
      ctx.fillStyle = "rgba(148, 163, 184, 0.07)";
      ctx.font = "700 18px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("BIO-LAB // SECTOR 07", width / 2, height / 2 + 12);
    };

    const drawExitDoor = (
      ctx: CanvasRenderingContext2D,
      state: GameState,
      isNearest: boolean,
      now: number
    ) => {
      const door = state.exitDoor;
      const unlocked = state.doorUnlocked;
      const left = door.x - door.width / 2;
      const top = door.y - door.height / 2;
      const pulse = 0.55 + 0.45 * Math.sin(now / 320);

      // Caution stripe mat in front of door
      ctx.fillStyle = unlocked
        ? "rgba(16, 185, 129, 0.12)"
        : "rgba(244, 63, 94, 0.08)";
      ctx.fillRect(left - 8, top + door.height, door.width + 16, 18);

      // Door frame
      drawRoundedRect(ctx, left - 6, top - 2, door.width + 12, door.height + 6, 4);
      ctx.fillStyle = "#1e293b";
      ctx.fill();
      ctx.lineWidth = isNearest ? 2.5 : 1.5;
      ctx.strokeStyle = unlocked ? "#34d399" : isNearest ? "#38bdf8" : "#64748b";
      ctx.stroke();

      if (unlocked) {
        // Parted blast doors showing emerald exit glow
        const grad = ctx.createLinearGradient(left, top, left, top + door.height);
        grad.addColorStop(0, "rgba(16, 185, 129, 0.95)");
        grad.addColorStop(1, "rgba(5, 150, 105, 0.3)");
        ctx.fillStyle = grad;
        ctx.fillRect(left + 20, top + 2, door.width - 40, door.height - 2);

        ctx.fillStyle = "#334155";
        ctx.fillRect(left, top + 2, 20, door.height - 2);
        ctx.fillRect(left + door.width - 20, top + 2, 20, door.height - 2);
      } else {
        // Closed heavy split blast doors
        ctx.fillStyle = "#334155";
        ctx.fillRect(left, top + 2, door.width / 2 - 2, door.height - 2);
        ctx.fillRect(left + door.width / 2 + 2, top + 2, door.width / 2 - 2, door.height - 2);

        // Lock seam glow
        ctx.fillStyle = `rgba(244, 63, 94, ${0.45 + pulse * 0.5})`;
        ctx.fillRect(door.x - 2, top + 4, 4, door.height - 6);
      }

      // Status LED bar
      ctx.fillStyle = unlocked ? "#34d399" : "#fb7185";
      ctx.fillRect(door.x - 24, top - 3, 48, 3);

      // Label
      ctx.font = "700 11px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillStyle = unlocked ? "#6ee7b7" : "#fda4af";
      ctx.fillText(
        unlocked ? "EXIT DOOR [OPEN]" : "EXIT DOOR [LOCKED]",
        door.x,
        top + door.height + 6
      );
    };

    const drawTerminal = (
      ctx: CanvasRenderingContext2D,
      obj: GameState["objects"][number],
      isNearest: boolean,
      now: number
    ) => {
      const left = obj.x - obj.width / 2;
      const top = obj.y - obj.height / 2;

      if (isNearest) {
        ctx.save();
        ctx.strokeStyle = "rgba(56, 189, 248, 0.7)";
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.arc(obj.x, obj.y, 58, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Desk base
      drawRoundedRect(ctx, left, top, obj.width, obj.height, 8);
      ctx.fillStyle = "#1e293b";
      ctx.fill();
      ctx.lineWidth = isNearest ? 2.5 : 1.5;
      ctx.strokeStyle = isNearest ? "#38bdf8" : "#0ea5e9";
      ctx.stroke();

      // Screen inset
      drawRoundedRect(ctx, left + 8, top + 8, obj.width - 16, obj.height - 22, 4);
      ctx.fillStyle = "#082f49";
      ctx.fill();

      // Animated data lines
      const flicker = 0.5 + 0.5 * Math.sin(now / 260);
      ctx.fillStyle = `rgba(56, 189, 248, ${0.55 + flicker * 0.4})`;
      ctx.fillRect(left + 13, top + 13, 32, 3);
      ctx.fillStyle = "rgba(34, 211, 238, 0.5)";
      ctx.fillRect(left + 13, top + 20, 44, 2.5);
      ctx.fillRect(left + 13, top + 26, 24, 2.5);

      // Keyboard strip
      ctx.fillStyle = "#475569";
      ctx.fillRect(left + 14, top + obj.height - 10, obj.width - 28, 4);

      ctx.font = "600 11px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillStyle = "#bae6fd";
      ctx.fillText(obj.name, obj.x, top + obj.height + 8);
    };

    const drawSafe = (
      ctx: CanvasRenderingContext2D,
      obj: GameState["objects"][number],
      isNearest: boolean,
      hasKeycard: boolean
    ) => {
      const left = obj.x - obj.width / 2;
      const top = obj.y - obj.height / 2;

      if (isNearest) {
        ctx.save();
        ctx.strokeStyle = "rgba(251, 191, 36, 0.75)";
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.arc(obj.x, obj.y, 54, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Vault housing
      drawRoundedRect(ctx, left, top, obj.width, obj.height, 8);
      ctx.fillStyle = "#27272a";
      ctx.fill();
      ctx.lineWidth = isNearest ? 2.5 : 2;
      ctx.strokeStyle = hasKeycard ? "#34d399" : isNearest ? "#fbbf24" : "#71717a";
      ctx.stroke();

      // Inner door bevel
      drawRoundedRect(ctx, left + 7, top + 7, obj.width - 14, obj.height - 14, 4);
      ctx.fillStyle = "#18181b";
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = "#52525b";
      ctx.stroke();

      // Keypad dial
      ctx.beginPath();
      ctx.arc(obj.x - 4, obj.y, 12, 0, Math.PI * 2);
      ctx.fillStyle = "#3f3f46";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = hasKeycard ? "#34d399" : "#fbbf24";
      ctx.stroke();

      // Handle bar
      ctx.fillStyle = "#a1a1aa";
      ctx.fillRect(obj.x + 12, obj.y - 8, 4, 16);

      ctx.font = "600 11px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillStyle = hasKeycard ? "#6ee7b7" : "#fde68a";
      ctx.fillText(hasKeycard ? "Locked Safe (Open)" : obj.name, obj.x, top + obj.height + 8);
    };

    const drawVance = (
      ctx: CanvasRenderingContext2D,
      obj: GameState["objects"][number],
      mood: string,
      isNearest: boolean,
      now: number
    ) => {
      const moodColor = getMoodColor(mood);
      const bob = Math.sin(now / 520) * 1.8;

      if (isNearest) {
        ctx.save();
        ctx.strokeStyle = moodColor;
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.arc(obj.x, obj.y, 50, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Mood aura
      ctx.beginPath();
      ctx.arc(obj.x, obj.y, 31, 0, Math.PI * 2);
      ctx.fillStyle = `${moodColor}22`;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = moodColor;
      ctx.stroke();

      // Lab coat shoulders
      drawRoundedRect(ctx, obj.x - 16, obj.y - 8 + bob, 32, 24, 10);
      ctx.fillStyle = "#e2e8f0";
      ctx.fill();
      ctx.strokeStyle = "#475569";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Head
      ctx.beginPath();
      ctx.arc(obj.x, obj.y - 10 + bob, 11, 0, Math.PI * 2);
      ctx.fillStyle = "#fde68a";
      ctx.fill();
      ctx.strokeStyle = "#334155";
      ctx.stroke();

      // Glasses band
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(obj.x - 7, obj.y - 12 + bob, 14, 3);

      // Clipboard accent
      ctx.fillStyle = "#38bdf8";
      ctx.fillRect(obj.x + 12, obj.y + 1 + bob, 8, 11);

      ctx.font = "600 11px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillStyle = "#f1f5f9";
      ctx.fillText(obj.name, obj.x, obj.y + 38);

      // Mood badge
      ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillStyle = moodColor;
      ctx.fillText(`mood: ${mood}`, obj.x, obj.y + 52);
    };

    const drawInteractPrompt = (
      ctx: CanvasRenderingContext2D,
      target: InteractableTarget,
      now: number
    ) => {
      const text = "Interact [E]";
      const floatY = Math.sin(now / 260) * 2;
      const anchorY = target.isDoor ? target.y + 42 : target.y - 46;
      ctx.font = "700 11px ui-monospace, SFMono-Regular, Menlo, monospace";
      const textW = ctx.measureText(text).width;
      const pillW = textW + 18;
      const pillH = 22;
      const pillX = target.x - pillW / 2;
      const pillY = anchorY - pillH / 2 + floatY;

      drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 11);
      ctx.fillStyle = "rgba(8, 47, 73, 0.94)";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#38bdf8";
      ctx.stroke();

      ctx.fillStyle = "#e0f2fe";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, target.x, pillY + pillH / 2 + 0.5);
    };

    const renderFrame = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      const bounds = boundsRef.current;
      const myId = selfIdRef.current;
      const me = myId ? playersRef.current.get(myId) : undefined;
      const currentState = gameStateRef.current;

      if (me && !isTypingInField()) {
        const keys = pressedKeysRef.current;
        let dx = 0;
        let dy = 0;
        if (keys.has("KeyW")) dy -= 1;
        if (keys.has("KeyS")) dy += 1;
        if (keys.has("KeyA")) dx -= 1;
        if (keys.has("KeyD")) dx += 1;

        if (dx !== 0 || dy !== 0) {
          const length = Math.hypot(dx, dy);
          dx /= length;
          dy /= length;

          const nextX = clamp(me.x + dx * MOVE_SPEED * dt, 10, bounds.width - bounds.size - 10);
          const nextY = clamp(me.y + dy * MOVE_SPEED * dt, 48, bounds.height - bounds.size - 10);

          me.x = nextX;
          me.y = nextY;

          const roundedX = Math.round(nextX);
          const roundedY = Math.round(nextY);
          const lastSent = lastSentRef.current;

          if (!lastSent || lastSent.x !== roundedX || lastSent.y !== roundedY) {
            lastSentRef.current = { x: roundedX, y: roundedY };
            socket.emit("player:move", { x: roundedX, y: roundedY });
            syncPlayerList();
          }
        }
      }

      const nextNearest = findNearestTarget(me, bounds, currentState);
      if (nextNearest?.id !== nearestTargetRef.current?.id) {
        nearestTargetRef.current = nextNearest;
        setNearestTarget(nextNearest);
      }

      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (canvas && ctx) {
        const dpr = window.devicePixelRatio || 1;
        const targetW = bounds.width * dpr;
        const targetH = bounds.height * dpr;
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = "#0b1120";
        ctx.fillRect(0, 0, bounds.width, bounds.height);

        drawGrid(ctx, bounds.width, bounds.height);
        drawLabWalls(ctx, bounds.width, bounds.height);

        if (currentState) {
          const hasKeycard = currentState.inventory.some((item) =>
            item.toLowerCase().includes("keycard")
          );
          drawExitDoor(
            ctx,
            currentState,
            nextNearest?.id === currentState.exitDoor.id,
            now
          );

          for (const obj of currentState.objects) {
            const isNear = nextNearest?.id === obj.id;
            if (obj.role === "terminal") {
              drawTerminal(ctx, obj, isNear, now);
            } else if (obj.role === "safe") {
              drawSafe(ctx, obj, isNear, hasKeycard);
            } else {
              drawVance(ctx, obj, currentState.npcMood, isNear, now);
            }
          }
        }

        const drawPlayers = Array.from(playersRef.current.values());
        drawPlayers.sort((a, b) => Number(a.id === myId) - Number(b.id === myId));

        for (const player of drawPlayers) {
          const isSelf = player.id === myId;
          const x = Math.round(player.x);
          const y = Math.round(player.y);

          ctx.fillStyle = player.color;
          ctx.fillRect(x, y, bounds.size, bounds.size);

          ctx.lineWidth = isSelf ? 2.5 : 1.5;
          ctx.strokeStyle = isSelf ? "#f8fafc" : "rgba(15, 23, 42, 0.8)";
          ctx.strokeRect(x, y, bounds.size, bounds.size);

          const isActing =
            processingRef.current.active && processingRef.current.playerId === player.id;
          ctx.font = "600 11px ui-monospace, SFMono-Regular, Menlo, monospace";
          ctx.textAlign = "center";
          ctx.textBaseline = "bottom";
          ctx.fillStyle = isActing ? "#fde68a" : isSelf ? "#f8fafc" : "#cbd5e1";
          const label = isActing ? "..." : isSelf ? "YOU" : shortId(player.id);
          ctx.fillText(label, x + bounds.size / 2, Math.max(12, y - 5));
        }

        if (nextNearest) {
          drawInteractPrompt(ctx, nextNearest, now);
        }
      }

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", clearKeys);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      socket.disconnect();
      socketRef.current = null;
    };
  }, []);

  const activeTargetName = selectedTargetName ?? nearestTarget?.name ?? null;
  const activeTargetDetails = (() => {
    if (!activeTargetName || !gameState) return null;
    if (activeTargetName === gameState.exitDoor.name) {
      return {
        name: gameState.exitDoor.name,
        description: gameState.doorUnlocked
          ? "Containment seal disengaged. The path out is open!"
          : "Sealed blast door. Requires the Master Exit Keycard.",
      };
    }
    return gameState.objects.find((o) => o.name === activeTargetName) ?? null;
  })();

  const sendAction = (rawMessage: string, explicitTarget?: string) => {
    const socket = socketRef.current;
    const targetName = explicitTarget ?? activeTargetName;
    const trimmed = rawMessage.trim();
    if (!socket || !targetName || !trimmed || processing.active) {
      return;
    }
    setActionError(null);
    socket.emit("playerAction", {
      playerId: selfId ?? socket.id,
      targetName,
      message: trimmed,
    });
    setMessageInput("");
    inputRef.current?.blur();
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    sendAction(messageInput);
  };

  const handleReset = () => {
    if (processing.active) return;
    socketRef.current?.emit("game:reset");
    setSelectedTargetName(null);
    setActionError(null);
    setMessageInput("");
  };

  const selfPlayer = selfId ? playerList.find((p) => p.id === selfId) : undefined;
  const statusStyles: Record<ConnectionStatus, string> = {
    connected: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30",
    connecting: "bg-amber-500/15 text-amber-300 ring-amber-500/30",
    disconnected: "bg-rose-500/15 text-rose-300 ring-rose-500/30",
  };
  const dotStyles: Record<ConnectionStatus, string> = {
    connected: "bg-emerald-400",
    connecting: "bg-amber-400",
    disconnected: "bg-rose-400",
  };

  const renderKeyCap = (code: string, label: string) => {
    const active = activeKeys.includes(code);
    return (
      <span
        className={`flex h-7 w-7 items-center justify-center rounded border font-mono text-[11px] font-semibold transition-colors ${
          active
            ? "border-sky-400 bg-sky-500/25 text-sky-200"
            : "border-slate-700 bg-slate-800/80 text-slate-300"
        }`}
      >
        {label}
      </span>
    );
  };

  const moodColor = getMoodColor(gameState?.npcMood ?? "guarded");

  return (
    <div className="w-full space-y-4">
      {gameState?.doorUnlocked && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-emerald-500/50 bg-gradient-to-r from-emerald-950/90 via-emerald-900/70 to-teal-950/90 px-5 py-4 shadow-lg shadow-emerald-950/50">
          <div className="space-y-1">
            <p className="font-mono text-xs font-semibold tracking-widest text-emerald-300 uppercase">
              Lockdown Lifted
            </p>
            <h2 className="text-xl font-bold text-white">
              Victory — Exit Door Unlocked!
            </h2>
            <p className="text-sm text-emerald-100/80">
              Your team cracked Sector 7 with {gameState.inventory.length} item
              {gameState.inventory.length === 1 ? "" : "s"} recovered.
            </p>
          </div>
          <button
            type="button"
            onClick={handleReset}
            disabled={processing.active}
            className="rounded-lg border border-emerald-400/60 bg-emerald-500/20 px-4 py-2 text-sm font-semibold text-emerald-100 transition hover:bg-emerald-500/35 disabled:opacity-50"
          >
            Play Again
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        {/* Left: Status + 2D Canvas + Interaction Bar */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 px-4 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <span
                className={`inline-flex items-center gap-2 rounded-full px-2.5 py-1 font-medium ring-1 ring-inset ${statusStyles[status]}`}
              >
                <span className={`h-2 w-2 rounded-full ${dotStyles[status]}`} />
                {status}
              </span>
              <span className="text-slate-400">
                Players:{" "}
                <strong className="font-mono text-slate-100">{playerList.length}</strong>
              </span>
              <span
                className="inline-flex items-center gap-1.5 rounded-full bg-slate-800/80 px-2.5 py-1 font-mono text-[11px] ring-1 ring-inset ring-slate-700"
                style={{ color: moodColor }}
              >
                Dr. Vance: <strong>{gameState?.npcMood ?? "guarded"}</strong>
              </span>
              <span
                className={`inline-flex items-center rounded-full px-2.5 py-1 font-mono text-[11px] font-semibold ring-1 ring-inset ${
                  gameState?.doorUnlocked
                    ? "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30"
                    : "bg-rose-500/15 text-rose-300 ring-rose-500/30"
                }`}
              >
                {gameState?.doorUnlocked ? "DOOR: UNLOCKED" : "DOOR: LOCKED"}
              </span>
            </div>

            <div className="flex items-center gap-3 font-mono text-slate-300">
              {selfPlayer ? (
                <span className="inline-flex items-center gap-2">
                  <span
                    className="inline-block h-3 w-3 rounded-sm border border-white/70"
                    style={{ backgroundColor: selfPlayer.color }}
                  />
                  X:<strong className="text-slate-100">{Math.round(selfPlayer.x)}</strong>{" "}
                  Y:<strong className="text-slate-100">{Math.round(selfPlayer.y)}</strong>
                </span>
              ) : (
                <span className="text-slate-500">Connecting…</span>
              )}
              <button
                type="button"
                onClick={handleReset}
                disabled={processing.active}
                className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-sans font-medium text-slate-300 transition hover:border-slate-500 hover:text-white disabled:opacity-50"
              >
                Reset
              </button>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950 shadow-2xl shadow-black/40">
            <canvas
              ref={canvasRef}
              className="block aspect-[800/520] w-full"
              aria-label="Sector 7 multiplayer escape room canvas"
            />
          </div>

          {/* Interaction Composer */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[11px] uppercase tracking-wider text-slate-400">
                  Target:
                </span>
                {gameState &&
                  [...gameState.objects.map((o) => o.name), gameState.exitDoor.name].map(
                    (name) => {
                      const isSelected = activeTargetName === name;
                      const isNear = nearestTarget?.name === name;
                      return (
                        <button
                          key={name}
                          type="button"
                          onClick={() => {
                            setSelectedTargetName(name);
                            setActionError(null);
                            inputRef.current?.focus();
                          }}
                          className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                            isSelected
                              ? "bg-sky-500/25 text-sky-200 ring-1 ring-sky-400/60"
                              : isNear
                              ? "bg-slate-800 text-cyan-300 ring-1 ring-cyan-500/40"
                              : "bg-slate-800/60 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                          }`}
                        >
                          {name}
                        </button>
                      );
                    }
                  )}
              </div>

              {nearestTarget && (
                <span className="font-mono text-[11px] text-cyan-300">
                  Near {nearestTarget.name} · Press [E]
                </span>
              )}
            </div>

            {activeTargetDetails ? (
              <div className="space-y-2.5">
                <p className="text-xs text-slate-400">{activeTargetDetails.description}</p>

                <div className="flex flex-wrap gap-1.5">
                  {(QUICK_PROMPTS[activeTargetDetails.name] ?? []).map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={processing.active}
                      onClick={() => sendAction(prompt, activeTargetDetails.name)}
                      className="rounded-full border border-slate-700 bg-slate-800/70 px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-sky-500/60 hover:text-sky-200 disabled:opacity-40"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>

                <form onSubmit={handleSubmit} className="flex gap-2">
                  <input
                    ref={inputRef}
                    type="text"
                    value={messageInput}
                    onChange={(e) => setMessageInput(e.target.value)}
                    disabled={processing.active}
                    maxLength={400}
                    placeholder={
                      activeTargetDetails.name === "Suspect Dr. Vance"
                        ? "Ask Dr. Vance a question or confront her with a clue..."
                        : `Describe what you do with ${activeTargetDetails.name}...`
                    }
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none focus:ring-1 focus:ring-sky-400 disabled:opacity-50"
                  />
                  <button
                    type="submit"
                    disabled={processing.active || messageInput.trim().length === 0}
                    className="rounded-lg bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {processing.active ? "Thinking…" : "Send"}
                  </button>
                </form>
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Walk near an object on the canvas (and press{" "}
                <kbd className="rounded bg-slate-800 px-1 py-0.5 font-mono text-[11px] text-slate-300">
                  E
                </kbd>
                ) or click a target above to interact.
              </p>
            )}

            {actionError && (
              <p className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-300">
                {actionError}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap gap-2">
              {playerList.map((player) => {
                const isSelf = player.id === selfId;
                return (
                  <div
                    key={player.id}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-1 font-mono text-[11px] text-slate-300"
                  >
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-sm"
                      style={{ backgroundColor: player.color }}
                    />
                    <span className={isSelf ? "font-semibold text-slate-100" : ""}>
                      {isSelf ? "You" : shortId(player.id)}
                    </span>
                    <span className="text-slate-500">
                      ({Math.round(player.x)}, {Math.round(player.y)})
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-col items-center gap-1">
              {renderKeyCap("KeyW", "W")}
              <div className="flex gap-1">
                {renderKeyCap("KeyA", "A")}
                {renderKeyCap("KeyS", "S")}
                {renderKeyCap("KeyD", "D")}
              </div>
            </div>
          </div>
        </section>

        {/* Right: Inventory + Live AI Narration Log */}
        <aside className="flex flex-col gap-4 lg:max-h-[760px]">
          <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-300">
                Shared Team Inventory
              </h2>
              <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-400">
                {gameState?.inventory.length ?? 0}
              </span>
            </div>

            {gameState && gameState.inventory.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {gameState.inventory.map((item) => (
                  <span
                    key={item}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-200"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                    {item}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Empty — inspect the lab to uncover clues and items.
              </p>
            )}
          </div>

          <div className="flex min-h-[320px] flex-1 flex-col rounded-xl border border-slate-800 bg-slate-900/80 overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
              <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-cyan-300">
                AI Game Master Log
              </h2>
              <span className="font-mono text-[10px] text-slate-500">{aiModel}</span>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-4 text-sm">
              {(gameState?.narrationLog ?? []).map((entry) => (
                <article
                  key={entry.id}
                  className={`rounded-lg border p-3 space-y-1.5 ${
                    entry.targetName
                      ? "border-slate-800 bg-slate-950/70"
                      : "border-cyan-500/30 bg-cyan-950/30"
                  }`}
                >
                  {entry.targetName ? (
                    <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-mono">
                      <span className="text-sky-300">
                        {entry.playerLabel} → {entry.targetName}
                      </span>
                      <span style={{ color: getMoodColor(entry.npcMood) }}>
                        mood: {entry.npcMood}
                      </span>
                    </div>
                  ) : (
                    <div className="font-mono text-[11px] font-semibold text-cyan-300">
                      MISSION BRIEFING
                    </div>
                  )}

                  {entry.message && (
                    <p className="text-xs italic text-slate-400">“{entry.message}”</p>
                  )}

                  <p className="leading-relaxed text-slate-200">{entry.narration}</p>

                  {entry.unlockedItem && (
                    <div className="pt-1">
                      <span className="inline-flex items-center gap-1.5 rounded-md bg-amber-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-300 ring-1 ring-inset ring-amber-500/30">
                        + Unlocked: {entry.unlockedItem}
                      </span>
                    </div>
                  )}
                </article>
              ))}

              {processing.active && (
                <div className="rounded-lg border border-sky-500/30 bg-sky-950/30 px-3 py-2.5 text-xs text-sky-200 animate-pulse">
                  Game Master is resolving {processing.playerLabel} →{" "}
                  <strong>{processing.targetName}</strong>…
                </div>
              )}
              <div ref={logEndRef} />
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
