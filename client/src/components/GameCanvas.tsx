"use client";

import { useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";

interface PlayerState {
  id: string;
  x: number;
  y: number;
  color: string;
}

interface ArenaBounds {
  width: number;
  height: number;
  size: number;
}

interface InitPayload {
  selfId: string;
  players: PlayerState[];
  bounds: ArenaBounds;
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
const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL ?? "http://localhost:4000";

const KEY_CODES = new Set(["KeyW", "KeyA", "KeyS", "KeyD"]);

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function shortId(id: string): string {
  return id.slice(0, 4);
}

export default function GameCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const playersRef = useRef<Map<string, PlayerState>>(new Map());
  const selfIdRef = useRef<string | null>(null);
  const boundsRef = useRef<ArenaBounds>(DEFAULT_BOUNDS);
  const pressedKeysRef = useRef<Set<string>>(new Set());
  const lastSentRef = useRef<{ x: number; y: number } | null>(null);

  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const [playerList, setPlayerList] = useState<PlayerState[]>([]);
  const [selfId, setSelfId] = useState<string | null>(null);
  const [activeKeys, setActiveKeys] = useState<string[]>([]);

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

      const nextMap = new Map<string, PlayerState>();
      for (const player of payload.players) {
        nextMap.set(player.id, { ...player });
      }
      playersRef.current = nextMap;

      const me = nextMap.get(payload.selfId);
      lastSentRef.current = me ? { x: Math.round(me.x), y: Math.round(me.y) } : null;

      syncPlayerList();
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
      ctx.strokeStyle = "rgba(148, 163, 184, 0.08)";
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

    const renderFrame = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      const bounds = boundsRef.current;
      const myId = selfIdRef.current;
      const me = myId ? playersRef.current.get(myId) : undefined;

      if (me) {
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

          const nextX = clamp(me.x + dx * MOVE_SPEED * dt, 0, bounds.width - bounds.size);
          const nextY = clamp(me.y + dy * MOVE_SPEED * dt, 0, bounds.height - bounds.size);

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
        ctx.fillStyle = "#0f172a";
        ctx.fillRect(0, 0, bounds.width, bounds.height);

        drawGrid(ctx, bounds.width, bounds.height);

        const drawPlayers = Array.from(playersRef.current.values());
        // Draw remote players first so the local square renders on top
        drawPlayers.sort((a, b) => Number(a.id === myId) - Number(b.id === myId));

        for (const player of drawPlayers) {
          const isSelf = player.id === myId;
          const x = Math.round(player.x);
          const y = Math.round(player.y);

          ctx.fillStyle = player.color;
          ctx.fillRect(x, y, bounds.size, bounds.size);

          ctx.lineWidth = isSelf ? 2.5 : 1.5;
          ctx.strokeStyle = isSelf ? "#f8fafc" : "rgba(15, 23, 42, 0.7)";
          ctx.strokeRect(x, y, bounds.size, bounds.size);

          ctx.font = "600 11px ui-monospace, SFMono-Regular, Menlo, monospace";
          ctx.textAlign = "center";
          ctx.textBaseline = "bottom";
          ctx.fillStyle = isSelf ? "#f8fafc" : "#cbd5e1";
          const label = isSelf ? "YOU" : shortId(player.id);
          ctx.fillText(label, x + bounds.size / 2, Math.max(12, y - 5));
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
        className={`flex h-8 w-8 items-center justify-center rounded-md border font-mono text-xs font-semibold transition-colors ${
          active
            ? "border-sky-400 bg-sky-500/25 text-sky-200"
            : "border-slate-700 bg-slate-800/80 text-slate-300"
        }`}
      >
        {label}
      </span>
    );
  };

  return (
    <section className="w-full max-w-[800px] space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 px-4 py-3 text-sm">
        <div className="flex items-center gap-3">
          <span
            className={`inline-flex items-center gap-2 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${statusStyles[status]}`}
          >
            <span className={`h-2 w-2 rounded-full ${dotStyles[status]}`} />
            {status}
          </span>
          <span className="text-slate-400">
            Players:{" "}
            <strong className="font-mono text-slate-100">{playerList.length}</strong>
          </span>
        </div>

        <div className="flex items-center gap-4 font-mono text-xs text-slate-300">
          {selfPlayer ? (
            <span className="inline-flex items-center gap-2">
              <span
                className="inline-block h-3 w-3 rounded-sm border border-white/70"
                style={{ backgroundColor: selfPlayer.color }}
              />
              X: <strong className="text-slate-100">{Math.round(selfPlayer.x)}</strong>
              {"  "}Y: <strong className="text-slate-100">{Math.round(selfPlayer.y)}</strong>
            </span>
          ) : (
            <span className="text-slate-500">Waiting for server…</span>
          )}
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950 shadow-2xl shadow-black/40">
        <canvas
          ref={canvasRef}
          className="block aspect-[800/520] w-full"
          aria-label="Realtime multiplayer 2D game canvas"
        />
      </div>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-wrap gap-2">
          {playerList.map((player) => {
            const isSelf = player.id === selfId;
            return (
              <div
                key={player.id}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-1.5 font-mono text-xs text-slate-300"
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
  );
}
