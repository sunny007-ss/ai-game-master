"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import HowToPlayModal from "@/components/HowToPlayModal";
import {
  ACCENT_PALETTE,
  getMoodColor,
  renderScene,
  resolvePlayerMovement,
  type PlayerVisualMeta,
} from "@/lib/canvasRenderer";
import { soundEngine } from "@/lib/sound";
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

const MOVE_SPEED = 270; // px per second
const INTERACTION_RADIUS = 104;
const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL ?? "http://localhost:4000";

const KEY_CODES = new Set(["KeyW", "KeyA", "KeyS", "KeyD"]);

const EXIT_QUICK_PROMPTS = [
  "Test the exit seal",
  "Check what opens the exit",
  "Use your recovered item to unlock it",
];

function shortId(id: string): string {
  return id.slice(0, 4);
}

function isTypingInField(): boolean {
  const el = document.activeElement;
  if (!el) return false;
  const tag = el.tagName.toLowerCase();
  return tag === "input" || tag === "textarea" || (el as HTMLElement).isContentEditable;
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
      y: gameState.exitDoor.y + 34,
      description: gameState.doorUnlocked
        ? "The exit is open! You escaped!"
        : gameState.exitDoor.description,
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

export default function GameCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const playersRef = useRef<Map<string, PlayerState>>(new Map());
  const playerMetaRef = useRef<Map<string, PlayerVisualMeta>>(new Map());
  const remoteLastMoveAtRef = useRef<Map<string, number>>(new Map());
  const selfIdRef = useRef<string | null>(null);
  const boundsRef = useRef<ArenaBounds>(DEFAULT_BOUNDS);
  const gameStateRef = useRef<GameState | null>(null);
  const pressedKeysRef = useRef<Set<string>>(new Set());
  const lastSentRef = useRef<{ x: number; y: number } | null>(null);
  const nearestTargetRef = useRef<InteractableTarget | null>(null);
  const modalOpenRef = useRef<boolean>(false);
  const processingRef = useRef<ActionProcessingState>({
    active: false,
    kind: null,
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
    kind: null,
    playerId: null,
    playerLabel: null,
    targetName: null,
  });
  const [actionError, setActionError] = useState<string | null>(null);
  const [muted, setMuted] = useState<boolean>(false);
  const [howToPlayOpen, setHowToPlayOpen] = useState<boolean>(false);

  useEffect(() => {
    setMuted(soundEngine.isMuted());
  }, []);

  useEffect(() => {
    modalOpenRef.current = howToPlayOpen;
    if (howToPlayOpen) {
      pressedKeysRef.current.clear();
      setActiveKeys([]);
    }
  }, [howToPlayOpen]);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [gameState?.narrationLog.length, processing.active]);

  useEffect(() => {
    setSelectedTargetName(null);
    setMessageInput("");
    setActionError(null);
  }, [gameState?.scenarioId]);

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
      const nextMeta = new Map<string, PlayerVisualMeta>();
      for (const player of payload.players) {
        nextMap.set(player.id, { ...player });
        nextMeta.set(player.id, {
          facingX: 0,
          facingY: 1,
          walkPhase: 0,
          isMoving: false,
        });
      }
      playersRef.current = nextMap;
      playerMetaRef.current = nextMeta;

      const me = nextMap.get(payload.selfId);
      lastSentRef.current = me ? { x: Math.round(me.x), y: Math.round(me.y) } : null;

      syncPlayerList();
    });

    socket.on("players:reset", (players: PlayerState[]) => {
      const nextMap = new Map<string, PlayerState>();
      for (const player of players) {
        nextMap.set(player.id, { ...player });
        playerMetaRef.current.set(player.id, {
          facingX: 0,
          facingY: 1,
          walkPhase: 0,
          isMoving: false,
        });
      }
      playersRef.current = nextMap;

      const myId = selfIdRef.current;
      const me = myId ? nextMap.get(myId) : undefined;
      lastSentRef.current = me ? { x: Math.round(me.x), y: Math.round(me.y) } : null;

      pressedKeysRef.current.clear();
      setActiveKeys([]);
      syncPlayerList();
    });

    socket.on("gameStateUpdate", (nextState: GameState) => {
      const prev = gameStateRef.current;
      if (prev) {
        if (nextState.scenarioId !== prev.scenarioId) {
          soundEngine.playNewMystery();
        } else {
          if (!prev.doorUnlocked && nextState.doorUnlocked) {
            soundEngine.playDoorUnlocked();
          } else if (nextState.inventory.length > prev.inventory.length) {
            soundEngine.playItemFound();
          }
        }
      }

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
      playerMetaRef.current.set(player.id, {
        facingX: 0,
        facingY: 1,
        walkPhase: 0,
        isMoving: false,
      });
      syncPlayerList();
    });

    socket.on("player:moved", (payload: MovePayload) => {
      const target = playersRef.current.get(payload.id);
      if (!target || payload.id === selfIdRef.current) {
        return;
      }
      const dx = payload.x - target.x;
      const dy = payload.y - target.y;
      if (dx !== 0 || dy !== 0) {
        const meta = playerMetaRef.current.get(payload.id) ?? {
          facingX: 0,
          facingY: 1,
          walkPhase: 0,
          isMoving: false,
        };
        const mag = Math.hypot(dx, dy);
        meta.facingX = dx / mag;
        meta.facingY = dy / mag;
        meta.isMoving = true;
        playerMetaRef.current.set(payload.id, meta);
        remoteLastMoveAtRef.current.set(payload.id, performance.now());
      }
      target.x = payload.x;
      target.y = payload.y;
      syncPlayerList();
    });

    socket.on("player:left", (payload: { id: string }) => {
      playersRef.current.delete(payload.id);
      playerMetaRef.current.delete(payload.id);
      remoteLastMoveAtRef.current.delete(payload.id);
      syncPlayerList();
    });

    const clearKeys = () => {
      if (pressedKeysRef.current.size > 0) {
        pressedKeysRef.current.clear();
        setActiveKeys([]);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      soundEngine.unlock();

      if (modalOpenRef.current) {
        return;
      }

      if (isTypingInField()) {
        if (event.key === "Escape") {
          (document.activeElement as HTMLElement | null)?.blur();
        }
        return;
      }

      if (event.code === "KeyE") {
        const currentNearest = nearestTargetRef.current;
        if (currentNearest && !processingRef.current.active) {
          event.preventDefault();
          clearKeys();
          soundEngine.playInteract();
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

    const renderFrame = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      const bounds = boundsRef.current;
      const myId = selfIdRef.current;
      const me = myId ? playersRef.current.get(myId) : undefined;
      const currentState = gameStateRef.current;

      if (me) {
        const myMeta = playerMetaRef.current.get(me.id) ?? {
          facingX: 0,
          facingY: 1,
          walkPhase: 0,
          isMoving: false,
        };

        if (!isTypingInField() && !modalOpenRef.current) {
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
            myMeta.facingX = dx;
            myMeta.facingY = dy;

            const resolved = resolvePlayerMovement(
              me.x,
              me.y,
              dx * MOVE_SPEED * dt,
              dy * MOVE_SPEED * dt,
              bounds,
              currentState
            );

            const movedDist = Math.hypot(resolved.x - me.x, resolved.y - me.y);
            me.x = resolved.x;
            me.y = resolved.y;

            if (movedDist > 0.25) {
              myMeta.isMoving = true;
              myMeta.walkPhase += dt * 13;
              soundEngine.playFootstep();
            } else {
              myMeta.isMoving = false;
            }

            const roundedX = Math.round(resolved.x);
            const roundedY = Math.round(resolved.y);
            const lastSent = lastSentRef.current;

            if (!lastSent || lastSent.x !== roundedX || lastSent.y !== roundedY) {
              lastSentRef.current = { x: roundedX, y: roundedY };
              socket.emit("player:move", { x: roundedX, y: roundedY });
              syncPlayerList();
            }
          } else {
            myMeta.isMoving = false;
          }
        } else {
          myMeta.isMoving = false;
        }

        playerMetaRef.current.set(me.id, myMeta);
      }

      // Advance walk animation for remote players who moved recently
      for (const [id, lastMoveAt] of remoteLastMoveAtRef.current.entries()) {
        const meta = playerMetaRef.current.get(id);
        if (!meta) continue;
        if (now - lastMoveAt < 120) {
          meta.isMoving = true;
          meta.walkPhase += dt * 13;
        } else {
          meta.isMoving = false;
        }
      }

      const nextNearest = findNearestTarget(me, bounds, currentState);
      if (
        nextNearest?.id !== nearestTargetRef.current?.id ||
        nextNearest?.name !== nearestTargetRef.current?.name
      ) {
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
        renderScene({
          ctx,
          bounds,
          gameState: currentState,
          players: Array.from(playersRef.current.values()),
          playerMeta: playerMetaRef.current,
          selfId: myId,
          nearestTarget: nextNearest,
          processing: processingRef.current,
          now,
        });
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
          ? "The exit is open! You escaped!"
          : gameState.exitDoor.description,
        suggestedPrompts: EXIT_QUICK_PROMPTS,
      };
    }
    return gameState.objects.find((o) => o.name === activeTargetName) ?? null;
  })();

  const sendAction = (rawMessage: string, explicitTarget?: string) => {
    soundEngine.unlock();
    const socket = socketRef.current;
    const targetName = explicitTarget ?? activeTargetName;
    const trimmed = rawMessage.trim();
    if (!socket || !targetName || !trimmed || processing.active) {
      return;
    }
    soundEngine.playInteract();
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

  const handleNewMystery = () => {
    soundEngine.unlock();
    if (processing.active || !socketRef.current) return;
    soundEngine.playInteract();
    setActionError(null);
    socketRef.current.emit("resetGame");
  };

  const toggleMute = () => {
    soundEngine.unlock();
    const next = !muted;
    soundEngine.setMuted(next);
    setMuted(next);
    if (!next) {
      soundEngine.playInteract();
    }
  };

  const selfPlayer = selfId ? playerList.find((p) => p.id === selfId) : undefined;
  const accent = ACCENT_PALETTE[gameState?.themeAccent ?? "cyan"];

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
            ? "border-sky-400 bg-sky-500/25 text-sky-200 shadow-sm shadow-sky-500/30"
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
      <HowToPlayModal open={howToPlayOpen} onClose={() => setHowToPlayOpen(false)} />

      {/* Header Toolbar */}
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/90 bg-slate-900/65 px-4 py-3 backdrop-blur-xs">
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-widest ring-1 ring-inset ${accent.badgeClass}`}
            >
              {gameState?.roomLabel ?? "LOADING..."}
            </span>
            <h1 className="truncate text-xl font-semibold tracking-tight text-slate-100 sm:text-2xl">
              {gameState?.title ?? "AI Mystery Escape Room"}
            </h1>
          </div>
          <p className="text-xs text-slate-400">
            Co-op mystery escape room ·{" "}
            <kbd className="rounded bg-slate-800 px-1 py-0.5 font-mono text-[10px] text-slate-200">
              WASD
            </kbd>{" "}
            move ·{" "}
            <kbd className="rounded bg-slate-800 px-1 py-0.5 font-mono text-[10px] text-slate-200">
              E
            </kbd>{" "}
            interact
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setHowToPlayOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:bg-slate-700/80"
          >
            <svg
              className="h-3.5 w-3.5 text-amber-300"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="10" />
              <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
            How to Play
          </button>

          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? "Unmute sound effects" : "Mute sound effects"}
            aria-pressed={!muted}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
              muted
                ? "border-slate-700 bg-slate-900 text-slate-400 hover:border-slate-500 hover:text-slate-200"
                : "border-emerald-500/40 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20"
            }`}
          >
            {muted ? (
              <svg
                className="h-3.5 w-3.5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                <line x1="23" y1="9" x2="17" y2="15" />
                <line x1="17" y1="9" x2="23" y2="15" />
              </svg>
            ) : (
              <svg
                className="h-3.5 w-3.5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
              </svg>
            )}
            {muted ? "Muted" : "SFX On"}
          </button>

          <button
            type="button"
            onClick={handleNewMystery}
            disabled={processing.active || status !== "connected"}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3.5 py-1.5 text-xs font-semibold text-sky-100 transition hover:bg-sky-500/25 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <svg
              className={`h-3.5 w-3.5 ${
                processing.active && processing.kind === "scenario" ? "animate-spin" : ""
              }`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
              <path d="M3 3v5h5" />
              <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
              <path d="M16 16h5v5" />
            </svg>
            {processing.active && processing.kind === "scenario"
              ? "Generating…"
              : "New Mystery"}
          </button>
        </div>
      </header>

      {/* Victory Banner */}
      {gameState?.doorUnlocked && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-500/50 bg-gradient-to-r from-emerald-950/90 via-emerald-900/70 to-teal-950/90 px-5 py-4 shadow-xl shadow-emerald-950/40">
          <div className="space-y-1">
            <p className="font-mono text-xs font-semibold uppercase tracking-widest text-emerald-300">
              Escape Complete
            </p>
            <h2 className="text-xl font-bold text-white">
              Victory — {gameState.exitDoor.name} Unlocked!
            </h2>
            <p className="text-sm text-emerald-100/80">
              Your team solved <strong>{gameState.title}</strong> with{" "}
              {gameState.inventory.length} item{gameState.inventory.length === 1 ? "" : "s"}{" "}
              recovered.
            </p>
          </div>
          <button
            type="button"
            onClick={handleNewMystery}
            disabled={processing.active}
            className="rounded-lg border border-emerald-400/60 bg-emerald-500/20 px-4 py-2 text-sm font-semibold text-emerald-100 transition hover:bg-emerald-500/35 disabled:opacity-50"
          >
            {processing.active && processing.kind === "scenario"
              ? "Generating…"
              : "New Mystery"}
          </button>
        </div>
      )}

      {/* Main Responsive Desktop Layout */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        {/* Left Column: Status Bar + 2D Canvas + Interaction Bar */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800/90 bg-slate-900/70 px-3.5 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-medium ring-1 ring-inset ${statusStyles[status]}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${dotStyles[status]}`} />
                {status}
              </span>
              <span className="text-slate-400">
                Players:{" "}
                <strong className="font-mono text-slate-100">{playerList.length}</strong>
              </span>
              <span
                className="inline-flex items-center gap-1.5 rounded-full bg-slate-800/80 px-2.5 py-0.5 font-mono text-[11px] ring-1 ring-inset ring-slate-700"
                style={{ color: moodColor }}
              >
                {gameState?.npcName ?? "Suspect"}:{" "}
                <strong>{gameState?.npcMood ?? "guarded"}</strong>
              </span>
              <span
                className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold ring-1 ring-inset ${
                  gameState?.doorUnlocked
                    ? "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30"
                    : "bg-rose-500/15 text-rose-300 ring-rose-500/30"
                }`}
              >
                {gameState?.doorUnlocked ? "EXIT: OPEN" : "EXIT: SEALED"}
              </span>

              {processing.active && (
                <span className="inline-flex items-center gap-2 rounded-full bg-sky-500/15 px-2.5 py-0.5 font-mono text-[11px] font-medium text-sky-200 ring-1 ring-inset ring-sky-400/40">
                  <span className="inline-block h-1.5 w-1.5 animate-ping rounded-full bg-sky-400" />
                  {processing.kind === "scenario"
                    ? "Generating New Mystery…"
                    : "AI Thinking…"}
                </span>
              )}
            </div>

            <div className="font-mono text-[11px] text-slate-300">
              {selfPlayer ? (
                <span className="inline-flex items-center gap-2">
                  <span
                    className="inline-block h-2.5 w-2.5 rounded-full border border-white/70"
                    style={{ backgroundColor: selfPlayer.color }}
                  />
                  X:<strong className="text-slate-100">{Math.round(selfPlayer.x)}</strong>{" "}
                  Y:<strong className="text-slate-100">{Math.round(selfPlayer.y)}</strong>
                </span>
              ) : (
                <span className="text-slate-500">Connecting…</span>
              )}
            </div>
          </div>

          <div className="relative overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-950 shadow-2xl shadow-black/55 ring-1 ring-white/5">
            <canvas
              ref={canvasRef}
              className="block aspect-[800/520] w-full"
              aria-label="Retro-modern multiplayer escape room canvas"
            />
            {processing.active && processing.kind === "scenario" && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/75 backdrop-blur-xs">
                <div className="h-7 w-7 animate-spin rounded-full border-2 border-sky-400 border-t-transparent" />
                <p className="font-mono text-sm font-semibold text-sky-200">
                  Crafting a brand-new mystery…
                </p>
                <p className="text-xs text-slate-400">
                  Triggered by {processing.playerLabel}
                </p>
              </div>
            )}
          </div>

          {/* Interaction Composer */}
          <div className="rounded-xl border border-slate-800/90 bg-slate-900/75 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 font-mono text-[10px] uppercase tracking-wider text-slate-400">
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
                            soundEngine.unlock();
                            soundEngine.playInteract();
                            setSelectedTargetName(name);
                            setActionError(null);
                            inputRef.current?.focus();
                          }}
                          className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                            isSelected
                              ? "bg-sky-500/25 text-sky-200 ring-1 ring-sky-400/60"
                              : isNear
                              ? "bg-slate-800 text-amber-200 ring-1 ring-amber-400/40"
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
                <span className="font-mono text-[11px] text-amber-300">
                  Near {nearestTarget.name} · [E]
                </span>
              )}
            </div>

            {activeTargetDetails ? (
              <div className="space-y-2">
                <p className="text-xs text-slate-400">{activeTargetDetails.description}</p>

                <div className="flex flex-wrap gap-1.5">
                  {activeTargetDetails.suggestedPrompts.map((prompt) => (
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
                      activeTargetDetails.name === gameState?.npcName
                        ? `Ask ${activeTargetDetails.name} a question or confront them...`
                        : `Describe what you do with ${activeTargetDetails.name}...`
                    }
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none focus:ring-1 focus:ring-sky-400 disabled:opacity-50"
                  />
                  <button
                    type="submit"
                    disabled={processing.active || messageInput.trim().length === 0}
                    className="rounded-lg bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {processing.active ? "AI Thinking…" : "Send"}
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

          {/* Connected Players + WASD Keycaps */}
          <div className="flex flex-wrap items-center justify-between gap-4 px-1">
            <div className="flex flex-wrap gap-2">
              {playerList.map((player) => {
                const isSelf = player.id === selfId;
                return (
                  <div
                    key={player.id}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-1 font-mono text-[11px] text-slate-300"
                  >
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: player.color }}
                    />
                    <span className={isSelf ? "font-semibold text-slate-100" : ""}>
                      {isSelf ? "You" : `#${shortId(player.id)}`}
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

        {/* Right Column: Inventory + Live AI Narration Log */}
        <aside className="flex flex-col gap-3 lg:h-[calc(100vh-120px)] lg:min-h-[600px] lg:max-h-[820px]">
          <div className="rounded-xl border border-slate-800/90 bg-slate-900/75 p-4 space-y-2.5">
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
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-200 shadow-xs"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                    {item}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Empty — inspect the room to uncover clues and items.
              </p>
            )}
          </div>

          <div className="flex min-h-[340px] flex-1 flex-col overflow-hidden rounded-xl border border-slate-800/90 bg-slate-900/75">
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
              <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-cyan-300">
                AI Game Master Log
              </h2>
              <span className="font-mono text-[10px] text-slate-500">{aiModel}</span>
            </div>

            <div className="log-scroll flex-1 space-y-3 overflow-y-auto p-4 text-sm">
              {(gameState?.narrationLog ?? []).map((entry) => (
                <article
                  key={entry.id}
                  className={`space-y-1.5 rounded-lg border p-3 ${
                    entry.targetName
                      ? "border-slate-800 bg-slate-950/75"
                      : "border-amber-500/30 bg-amber-950/20"
                  }`}
                >
                  {entry.targetName ? (
                    <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-[11px]">
                      <span className="text-sky-300">
                        {entry.playerLabel} → {entry.targetName}
                      </span>
                      <span style={{ color: getMoodColor(entry.npcMood) }}>
                        mood: {entry.npcMood}
                      </span>
                    </div>
                  ) : (
                    <div className="font-mono text-[11px] font-semibold text-amber-300">
                      {gameState?.title ? gameState.title.toUpperCase() : "MISSION BRIEFING"}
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
                <div className="flex items-center gap-2.5 rounded-lg border border-sky-500/30 bg-sky-950/30 px-3 py-2.5 text-xs text-sky-200">
                  <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-sky-400" />
                  {processing.kind === "scenario" ? (
                    <span>
                      <strong>AI Thinking…</strong> Crafting a brand-new mystery for your team
                      (triggered by {processing.playerLabel}).
                    </span>
                  ) : (
                    <span>
                      <strong>AI Thinking…</strong> Resolving {processing.playerLabel} →{" "}
                      <strong>{processing.targetName}</strong>.
                    </span>
                  )}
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
