import type {
  ActionProcessingState,
  ArenaBounds,
  GameState,
  InteractableTarget,
  InteractiveObject,
  PlayerState,
  ThemeAccent,
} from "@/types/game";

export interface PlayerVisualMeta {
  facingX: number;
  facingY: number;
  walkPhase: number;
  isMoving: boolean;
}

export interface AccentPalette {
  primary: string;
  primarySoft: string;
  border: string;
  badgeClass: string;
  bg: string;
  tileA: string;
  tileB: string;
  wallTop: string;
  wallFace: string;
  runner: string;
  runnerTrim: string;
  textLight: string;
}

export const ACCENT_PALETTE: Record<ThemeAccent, AccentPalette> = {
  cyan: {
    primary: "#38bdf8",
    primarySoft: "rgba(56, 189, 248, 0.25)",
    border: "#0ea5e9",
    badgeClass: "bg-cyan-500/15 text-cyan-300 ring-cyan-500/30",
    bg: "#09101c",
    tileA: "#131c2e",
    tileB: "#101827",
    wallTop: "#1e293b",
    wallFace: "#0f172a",
    runner: "rgba(14, 165, 233, 0.09)",
    runnerTrim: "rgba(56, 189, 248, 0.26)",
    textLight: "#bae6fd",
  },
  amber: {
    primary: "#fbbf24",
    primarySoft: "rgba(251, 191, 36, 0.24)",
    border: "#d97706",
    badgeClass: "bg-amber-500/15 text-amber-300 ring-amber-500/30",
    bg: "#120d07",
    tileA: "#231910",
    tileB: "#1d140c",
    wallTop: "#2c2015",
    wallFace: "#171009",
    runner: "rgba(217, 119, 6, 0.12)",
    runnerTrim: "rgba(251, 191, 36, 0.28)",
    textLight: "#fde68a",
  },
  violet: {
    primary: "#a78bfa",
    primarySoft: "rgba(167, 139, 250, 0.25)",
    border: "#7c3aed",
    badgeClass: "bg-violet-500/15 text-violet-300 ring-violet-500/30",
    bg: "#0e0a1a",
    tileA: "#1b142d",
    tileB: "#161026",
    wallTop: "#241b3b",
    wallFace: "#120d21",
    runner: "rgba(124, 58, 237, 0.12)",
    runnerTrim: "rgba(167, 139, 250, 0.28)",
    textLight: "#ddd6fe",
  },
  emerald: {
    primary: "#34d399",
    primarySoft: "rgba(52, 211, 153, 0.24)",
    border: "#059669",
    badgeClass: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30",
    bg: "#07120f",
    tileA: "#10221d",
    tileB: "#0c1b17",
    wallTop: "#173028",
    wallFace: "#091713",
    runner: "rgba(16, 185, 129, 0.10)",
    runnerTrim: "rgba(52, 211, 153, 0.28)",
    textLight: "#a7f3d0",
  },
  rose: {
    primary: "#fb7185",
    primarySoft: "rgba(251, 113, 133, 0.24)",
    border: "#e11d48",
    badgeClass: "bg-rose-500/15 text-rose-300 ring-rose-500/30",
    bg: "#13080d",
    tileA: "#24121a",
    tileB: "#1d0e15",
    wallTop: "#2f1822",
    wallFace: "#14090e",
    runner: "rgba(225, 29, 72, 0.10)",
    runnerTrim: "rgba(251, 113, 133, 0.26)",
    textLight: "#fecdd3",
  },
};

export const WALL_SIDE = 28;
export const WALL_TOP = 54;
export const WALL_BOTTOM = 24;

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Solid footprint for collision detection (slightly inset for natural 2.5D overlap). */
function getObjectCollider(obj: InteractiveObject): Rect {
  if (obj.role === "npc") {
    return {
      left: obj.x - 16,
      top: obj.y - 6,
      right: obj.x + 16,
      bottom: obj.y + 20,
    };
  }
  return {
    left: obj.x - obj.width / 2 + 4,
    top: obj.y - obj.height / 2 + 10,
    right: obj.x + obj.width / 2 - 4,
    bottom: obj.y + obj.height / 2 - 2,
  };
}

function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Axis-separated wall + object collision resolution so players slide smoothly along edges. */
export function resolvePlayerMovement(
  currentX: number,
  currentY: number,
  dx: number,
  dy: number,
  bounds: ArenaBounds,
  gameState: GameState | null
): { x: number; y: number; collided: boolean } {
  const minX = WALL_SIDE + 2;
  const maxX = bounds.width - WALL_SIDE - bounds.size - 2;
  const minY = WALL_TOP + 2;
  const maxY = bounds.height - WALL_BOTTOM - bounds.size - 2;

  const colliders = (gameState?.objects ?? []).map(getObjectCollider);

  let nextX = clamp(currentX + dx, minX, maxX);
  let nextY = currentY;
  let collided = nextX !== currentX + dx;

  const playerRectAt = (px: number, py: number): Rect => ({
    left: px + 4,
    top: py + 10,
    right: px + bounds.size - 4,
    bottom: py + bounds.size - 2,
  });

  if (colliders.some((c) => rectsOverlap(playerRectAt(nextX, nextY), c))) {
    nextX = currentX;
    collided = true;
  }

  let candidateY = clamp(currentY + dy, minY, maxY);
  if (candidateY !== currentY + dy) {
    collided = true;
  }
  if (colliders.some((c) => rectsOverlap(playerRectAt(nextX, candidateY), c))) {
    candidateY = currentY;
    collided = true;
  }

  return { x: nextX, y: candidateY, collided };
}

export function getMoodColor(mood: string): string {
  const lower = mood.toLowerCase();
  if (
    lower.includes("coop") ||
    lower.includes("reliev") ||
    lower.includes("help") ||
    lower.includes("calm") ||
    lower.includes("trust")
  ) {
    return "#34d399";
  }
  if (
    lower.includes("hostil") ||
    lower.includes("angry") ||
    lower.includes("defens") ||
    lower.includes("alarm") ||
    lower.includes("panic")
  ) {
    return "#fb7185";
  }
  if (
    lower.includes("anx") ||
    lower.includes("nerv") ||
    lower.includes("confess") ||
    lower.includes("guilt") ||
    lower.includes("shaken")
  ) {
    return "#fbbf24";
  }
  return "#94a3b8";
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

function tileHash(tx: number, ty: number): number {
  return ((tx * 73856093) ^ (ty * 19349663)) & 0xff;
}

function drawTiledFloor(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  accent: AccentPalette,
  roomLabel: string
) {
  const tile = 40;
  const startX = WALL_SIDE;
  const startY = WALL_TOP;
  const endX = width - WALL_SIDE;
  const endY = height - WALL_BOTTOM;

  ctx.save();
  ctx.beginPath();
  ctx.rect(startX, startY, endX - startX, endY - startY);
  ctx.clip();

  for (let y = startY, ty = 0; y < endY; y += tile, ty += 1) {
    for (let x = startX, tx = 0; x < endX; x += tile, tx += 1) {
      const even = (tx + ty) % 2 === 0;
      ctx.fillStyle = even ? accent.tileA : accent.tileB;
      ctx.fillRect(x, y, tile, tile);

      // Subtle bevel edge
      ctx.strokeStyle = "rgba(255, 255, 255, 0.028)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + 0.5, y + tile - 0.5);
      ctx.lineTo(x + 0.5, y + 0.5);
      ctx.lineTo(x + tile - 0.5, y + 0.5);
      ctx.stroke();

      // Grout shadow
      ctx.strokeStyle = "rgba(0, 0, 0, 0.25)";
      ctx.beginPath();
      ctx.moveTo(x + tile - 0.5, y + 0.5);
      ctx.lineTo(x + tile - 0.5, y + tile - 0.5);
      ctx.lineTo(x + 0.5, y + tile - 0.5);
      ctx.stroke();

      // Deterministic micro-speckle / rivet texture
      const h = tileHash(tx, ty);
      if (h > 210) {
        ctx.fillStyle = "rgba(255, 255, 255, 0.04)";
        ctx.fillRect(x + (h % 28) + 6, y + ((h >> 2) % 28) + 6, 2, 2);
      } else if (h < 36) {
        ctx.fillStyle = "rgba(0, 0, 0, 0.16)";
        ctx.fillRect(x + 6, y + 6, 2, 2);
        ctx.fillRect(x + tile - 8, y + tile - 8, 2, 2);
      }
    }
  }

  // Center runner carpet leading toward the Exit Door
  const runnerW = 112;
  const runnerX = width / 2 - runnerW / 2;
  ctx.fillStyle = accent.runner;
  ctx.fillRect(runnerX, startY, runnerW, endY - startY - 40);
  ctx.strokeStyle = accent.runnerTrim;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(runnerX + 6, startY);
  ctx.lineTo(runnerX + 6, endY - 40);
  ctx.moveTo(runnerX + runnerW - 6, startY);
  ctx.lineTo(runnerX + runnerW - 6, endY - 40);
  ctx.stroke();

  // Floor center room emblem
  ctx.strokeStyle = "rgba(255, 255, 255, 0.045)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(width / 2, height / 2 + 12, 62, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = "rgba(226, 232, 240, 0.09)";
  ctx.font = "700 13px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(roomLabel, width / 2, height / 2 + 12);

  // Inner wall drop shadow cast onto the floor
  const topShadow = ctx.createLinearGradient(0, startY, 0, startY + 22);
  topShadow.addColorStop(0, "rgba(0, 0, 0, 0.55)");
  topShadow.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = topShadow;
  ctx.fillRect(startX, startY, endX - startX, 22);

  const leftShadow = ctx.createLinearGradient(startX, 0, startX + 16, 0);
  leftShadow.addColorStop(0, "rgba(0, 0, 0, 0.4)");
  leftShadow.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = leftShadow;
  ctx.fillRect(startX, startY, 16, endY - startY);

  const rightShadow = ctx.createLinearGradient(endX, 0, endX - 16, 0);
  rightShadow.addColorStop(0, "rgba(0, 0, 0, 0.4)");
  rightShadow.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = rightShadow;
  ctx.fillRect(endX - 16, startY, 16, endY - startY);

  ctx.restore();
}

function drawWalls(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  accent: AccentPalette
) {
  // Top back wall (face + molding cap)
  ctx.fillStyle = accent.wallTop;
  ctx.fillRect(0, 0, width, 24);
  ctx.fillStyle = accent.wallFace;
  ctx.fillRect(0, 24, width, WALL_TOP - 24);

  // Subtle vertical paneling on top wall face
  ctx.strokeStyle = "rgba(255, 255, 255, 0.045)";
  ctx.lineWidth = 1;
  for (let x = WALL_SIDE; x < width - WALL_SIDE; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 24);
    ctx.lineTo(x + 0.5, WALL_TOP);
    ctx.stroke();
  }

  // Left & Right walls
  ctx.fillStyle = accent.wallTop;
  ctx.fillRect(0, 0, WALL_SIDE, height);
  ctx.fillRect(width - WALL_SIDE, 0, WALL_SIDE, height);

  // Bottom wall
  ctx.fillRect(0, height - WALL_BOTTOM, width, WALL_BOTTOM);

  // Inner wall trim border
  ctx.strokeStyle = accent.primarySoft;
  ctx.lineWidth = 2;
  ctx.strokeRect(
    WALL_SIDE + 0.5,
    WALL_TOP + 0.5,
    width - WALL_SIDE * 2 - 1,
    height - WALL_TOP - WALL_BOTTOM - 1
  );

  // Corner brass/steel bolts
  ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
  const bolts: Array<[number, number]> = [
    [14, 14],
    [width - 14, 14],
    [14, height - 12],
    [width - 14, height - 12],
  ];
  for (const [bx, by] of bolts) {
    ctx.beginPath();
    ctx.arc(bx, by, 3, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawExitDoor(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  isNearest: boolean,
  accent: AccentPalette,
  now: number
) {
  const door = state.exitDoor;
  const unlocked = state.doorUnlocked;
  const left = door.x - door.width / 2;
  const top = 6;
  const doorH = WALL_TOP - top + 2;
  const pulse = 0.55 + 0.45 * Math.sin(now / 320);

  // Spill light on tiled floor in front of door
  const spill = ctx.createRadialGradient(
    door.x,
    WALL_TOP,
    8,
    door.x,
    WALL_TOP + 22,
    unlocked ? 120 : 68
  );
  if (unlocked) {
    spill.addColorStop(0, "rgba(52, 211, 153, 0.42)");
    spill.addColorStop(1, "rgba(52, 211, 153, 0)");
  } else {
    spill.addColorStop(0, `rgba(251, 113, 133, ${0.14 + pulse * 0.1})`);
    spill.addColorStop(1, "rgba(251, 113, 133, 0)");
  }
  ctx.fillStyle = spill;
  ctx.fillRect(door.x - 130, WALL_TOP, 260, 120);

  // Side bulkhead pillars
  drawRoundedRect(ctx, left - 12, top, 12, doorH + 2, 3);
  ctx.fillStyle = "#334155";
  ctx.fill();
  drawRoundedRect(ctx, left + door.width, top, 12, doorH + 2, 3);
  ctx.fill();

  // Door frame recess
  ctx.fillStyle = "#0b1120";
  ctx.fillRect(left, top + 6, door.width, doorH - 6);

  if (unlocked) {
    const grad = ctx.createLinearGradient(left, top, left, WALL_TOP);
    grad.addColorStop(0, "#6ee7b7");
    grad.addColorStop(0.5, "#10b981");
    grad.addColorStop(1, "#065f46");
    ctx.fillStyle = grad;
    ctx.fillRect(left + 22, top + 6, door.width - 44, doorH - 6);

    // Retracted blast door leaves
    ctx.fillStyle = "#475569";
    ctx.fillRect(left, top + 6, 22, doorH - 6);
    ctx.fillRect(left + door.width - 22, top + 6, 22, doorH - 6);
  } else {
    // Closed heavy double blast door with seam & rivets
    ctx.fillStyle = "#334155";
    ctx.fillRect(left + 2, top + 8, door.width / 2 - 4, doorH - 8);
    ctx.fillRect(left + door.width / 2 + 2, top + 8, door.width / 2 - 4, doorH - 8);

    // Metallic cross-bars
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(left + 6, top + 20, door.width / 2 - 12, 6);
    ctx.fillRect(left + door.width / 2 + 6, top + 20, door.width / 2 - 12, 6);
    ctx.fillRect(left + 6, top + 34, door.width / 2 - 12, 6);
    ctx.fillRect(left + door.width / 2 + 6, top + 34, door.width / 2 - 12, 6);

    // Center lock light seam
    ctx.fillStyle = `rgba(251, 113, 133, ${0.55 + pulse * 0.45})`;
    ctx.fillRect(door.x - 2, top + 8, 4, doorH - 8);
  }

  // Highlight outline when nearest
  if (isNearest) {
    ctx.strokeStyle = unlocked ? "#34d399" : accent.primary;
    ctx.lineWidth = 2;
    ctx.strokeRect(left - 2, top + 4, door.width + 4, doorH - 2);
  }

  // Status beacon bar above door
  drawRoundedRect(ctx, door.x - 28, top - 1, 56, 6, 3);
  ctx.fillStyle = unlocked ? "#34d399" : "#fb7185";
  ctx.fill();

  // Exit threshold mat
  ctx.strokeStyle = unlocked ? "rgba(52, 211, 153, 0.5)" : "rgba(251, 113, 133, 0.35)";
  ctx.setLineDash([6, 4]);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(left + 4, WALL_TOP + 3, door.width - 8, 12);
  ctx.setLineDash([]);

  // Crisp sign label below threshold
  ctx.font = "700 10px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillStyle = unlocked ? "#6ee7b7" : "#fda4af";
  ctx.fillText(
    unlocked
      ? `${door.name.toUpperCase()} · OPEN`
      : `${door.name.toUpperCase()} · SEALED`,
    door.x,
    WALL_TOP + 20
  );
}

function drawClueStation(
  ctx: CanvasRenderingContext2D,
  obj: InteractiveObject,
  isNearest: boolean,
  accent: AccentPalette,
  now: number
) {
  const left = obj.x - obj.width / 2;
  const top = obj.y - obj.height / 2;

  // Ambient screen glow on floor
  const glow = ctx.createRadialGradient(obj.x, obj.y, 10, obj.x, obj.y, 76);
  glow.addColorStop(0, accent.primarySoft);
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(obj.x, obj.y, 76, 0, Math.PI * 2);
  ctx.fill();

  if (isNearest) {
    ctx.save();
    ctx.strokeStyle = accent.primary;
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.arc(obj.x, obj.y + 4, 58, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Contact shadow
  ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
  drawRoundedRect(ctx, left + 2, top + 14, obj.width, obj.height - 6, 8);
  ctx.fill();

  // Desk / console body
  drawRoundedRect(ctx, left, top, obj.width, obj.height, 8);
  ctx.fillStyle = "#263144";
  ctx.fill();
  ctx.lineWidth = isNearest ? 2.5 : 1.5;
  ctx.strokeStyle = isNearest ? accent.primary : accent.border;
  ctx.stroke();

  // Top bezel lip
  drawRoundedRect(ctx, left + 4, top + 4, obj.width - 8, obj.height - 16, 5);
  ctx.fillStyle = "#0b1220";
  ctx.fill();

  // Glowing animated screen lines
  const flicker = 0.6 + 0.4 * Math.sin(now / 260);
  ctx.fillStyle = accent.primary;
  ctx.globalAlpha = flicker;
  ctx.fillRect(left + 12, top + 11, 28, 3);
  ctx.globalAlpha = 0.55;
  ctx.fillRect(left + 12, top + 18, 46, 2.5);
  ctx.fillRect(left + 12, top + 24, 34, 2.5);
  ctx.fillRect(left + 12, top + 30, 18, 2.5);
  ctx.globalAlpha = 1;

  // Mini indicator LEDs on front desk edge
  ctx.fillStyle = "#34d399";
  ctx.fillRect(left + 12, top + obj.height - 8, 6, 3);
  ctx.fillStyle = accent.primary;
  ctx.fillRect(left + 22, top + obj.height - 8, 18, 3);
  ctx.fillStyle = "#475569";
  ctx.fillRect(left + 44, top + obj.height - 8, 22, 3);

  // Subtle floating clue diamond
  const bob = Math.sin(now / 380) * 2.5;
  ctx.save();
  ctx.translate(obj.x, top - 12 + bob);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = accent.primary;
  ctx.fillRect(-4, -4, 8, 8);
  ctx.restore();

  ctx.font = "600 11px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillStyle = accent.textLight;
  ctx.fillText(obj.name, obj.x, top + obj.height + 8);
}

function drawSafeVault(
  ctx: CanvasRenderingContext2D,
  obj: InteractiveObject,
  isNearest: boolean,
  unlocked: boolean,
  now: number
) {
  const left = obj.x - obj.width / 2;
  const top = obj.y - obj.height / 2;
  const blink = Math.sin(now / 420) > 0;

  if (isNearest) {
    ctx.save();
    ctx.strokeStyle = unlocked ? "#34d399" : "#fbbf24";
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.arc(obj.x, obj.y + 4, 54, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Contact shadow
  ctx.fillStyle = "rgba(0, 0, 0, 0.48)";
  drawRoundedRect(ctx, left + 4, top + 12, obj.width, obj.height - 4, 8);
  ctx.fill();

  // Outer armored vault box
  drawRoundedRect(ctx, left, top, obj.width, obj.height, 8);
  ctx.fillStyle = "#33333d";
  ctx.fill();
  ctx.lineWidth = isNearest ? 2.5 : 2;
  ctx.strokeStyle = unlocked ? "#34d399" : isNearest ? "#fbbf24" : "#71717a";
  ctx.stroke();

  // Inner door plate
  drawRoundedRect(ctx, left + 7, top + 7, obj.width - 14, obj.height - 14, 5);
  ctx.fillStyle = "#18181f";
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = "#52525b";
  ctx.stroke();

  // Combination dial
  ctx.beginPath();
  ctx.arc(obj.x - 6, obj.y + 2, 13, 0, Math.PI * 2);
  ctx.fillStyle = "#3f3f4a";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = unlocked ? "#34d399" : "#fbbf24";
  ctx.stroke();

  // Dial tick marks
  ctx.beginPath();
  ctx.arc(obj.x - 6, obj.y + 2, 5, 0, Math.PI * 2);
  ctx.fillStyle = "#18181f";
  ctx.fill();

  // Handle lever
  ctx.fillStyle = "#d4d4d8";
  drawRoundedRect(ctx, obj.x + 12, obj.y - 10, 5, 22, 2);
  ctx.fill();

  // Tiny status LED
  ctx.beginPath();
  ctx.arc(left + obj.width - 12, top + 12, 3, 0, Math.PI * 2);
  ctx.fillStyle = unlocked ? "#34d399" : blink ? "#fbbf24" : "#78350f";
  ctx.fill();

  // Corner rivets
  ctx.fillStyle = "#71717a";
  ctx.fillRect(left + 10, top + 10, 2.5, 2.5);
  ctx.fillRect(left + 10, top + obj.height - 12.5, 2.5, 2.5);

  ctx.font = "600 11px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillStyle = unlocked ? "#6ee7b7" : "#fde68a";
  ctx.fillText(obj.name, obj.x, top + obj.height + 8);
}

function drawNpcSprite(
  ctx: CanvasRenderingContext2D,
  obj: InteractiveObject,
  mood: string,
  isNearest: boolean,
  accent: AccentPalette,
  now: number
) {
  const moodColor = getMoodColor(mood);
  const bob = Math.sin(now / 520) * 1.8;

  // Mood ambient ring on floor
  const halo = ctx.createRadialGradient(obj.x, obj.y + 6, 8, obj.x, obj.y + 6, 52);
  halo.addColorStop(0, `${moodColor}38`);
  halo.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(obj.x, obj.y + 6, 52, 0, Math.PI * 2);
  ctx.fill();

  if (isNearest) {
    ctx.save();
    ctx.strokeStyle = moodColor;
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.arc(obj.x, obj.y + 4, 48, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Contact shadow
  ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
  ctx.beginPath();
  ctx.ellipse(obj.x, obj.y + 18, 18, 8, 0, 0, Math.PI * 2);
  ctx.fill();

  // Floor mood ring
  ctx.strokeStyle = moodColor;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(obj.x, obj.y + 17, 22, 10, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Coat torso
  drawRoundedRect(ctx, obj.x - 15, obj.y - 6 + bob, 30, 22, 9);
  ctx.fillStyle = "#e2e8f0";
  ctx.fill();
  ctx.strokeStyle = "#475569";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Tie / lapel accent
  ctx.fillStyle = moodColor;
  ctx.beginPath();
  ctx.moveTo(obj.x, obj.y - 5 + bob);
  ctx.lineTo(obj.x - 4, obj.y + 5 + bob);
  ctx.lineTo(obj.x + 4, obj.y + 5 + bob);
  ctx.closePath();
  ctx.fill();

  // Clipboard / prop
  drawRoundedRect(ctx, obj.x + 11, obj.y + 1 + bob, 9, 12, 2);
  ctx.fillStyle = accent.primary;
  ctx.fill();
  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Head
  ctx.beginPath();
  ctx.arc(obj.x, obj.y - 12 + bob, 11.5, 0, Math.PI * 2);
  ctx.fillStyle = "#fde68a";
  ctx.fill();
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Hair cap
  ctx.beginPath();
  ctx.arc(obj.x, obj.y - 14 + bob, 11.2, Math.PI, Math.PI * 2);
  ctx.fillStyle = "#334155";
  ctx.fill();

  // Glasses / eyes
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(obj.x - 7, obj.y - 13 + bob, 5, 3);
  ctx.fillRect(obj.x + 2, obj.y - 13 + bob, 5, 3);
  ctx.fillRect(obj.x - 2, obj.y - 12 + bob, 4, 1.5);

  ctx.font = "600 11px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillStyle = "#f1f5f9";
  ctx.fillText(obj.name, obj.x, obj.y + 34);

  ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillStyle = moodColor;
  ctx.fillText(`mood: ${mood}`, obj.x, obj.y + 48);
}

function drawPlayerAvatar(
  ctx: CanvasRenderingContext2D,
  player: PlayerState,
  bounds: ArenaBounds,
  meta: PlayerVisualMeta,
  isSelf: boolean,
  isActing: boolean,
  now: number
) {
  const cx = Math.round(player.x + bounds.size / 2);
  const footY = Math.round(player.y + bounds.size - 2);
  const walkBob = meta.isMoving ? Math.abs(Math.sin(meta.walkPhase)) * 3.5 : Math.sin(now / 700) * 0.8;

  // Ground shadow
  ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
  ctx.beginPath();
  ctx.ellipse(cx, footY, 14, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle selection ring under local player
  if (isSelf) {
    ctx.strokeStyle = "rgba(255, 255, 255, 0.65)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(cx, footY, 17, 7.5, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Animated feet
  const stride = meta.isMoving ? Math.sin(meta.walkPhase) * 4 : 0;
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(cx - 8, footY - 5 + stride * 0.5, 6, 6);
  ctx.fillRect(cx + 2, footY - 5 - stride * 0.5, 6, 6);

  // Coat / torso sprite
  drawRoundedRect(ctx, cx - 12, footY - 22 - walkBob, 24, 19, 7);
  ctx.fillStyle = player.color;
  ctx.fill();
  ctx.lineWidth = isSelf ? 2 : 1.5;
  ctx.strokeStyle = isSelf ? "#f8fafc" : "#0f172a";
  ctx.stroke();

  // Dark scarf/collar band
  ctx.fillStyle = "rgba(15, 23, 42, 0.6)";
  ctx.fillRect(cx - 9, footY - 22 - walkBob, 18, 4);

  // Head
  const headY = footY - 29 - walkBob;
  ctx.beginPath();
  ctx.arc(cx, headY, 9.5, 0, Math.PI * 2);
  ctx.fillStyle = "#f8fafc";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#0f172a";
  ctx.stroke();

  // Colored detective beret / cap rim
  ctx.beginPath();
  ctx.arc(cx, headY - 2, 9.5, Math.PI, Math.PI * 2);
  ctx.fillStyle = player.color;
  ctx.fill();
  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Directional eyes/visor peeking toward facing direction
  const eyeOffX = clamp(meta.facingX, -1, 1) * 3.5;
  const eyeOffY = clamp(meta.facingY, -0.5, 1) * 2;
  if (meta.facingY >= -0.45) {
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(cx - 4 + eyeOffX, headY + eyeOffY, 2.5, 3);
    ctx.fillRect(cx + 1.5 + eyeOffX, headY + eyeOffY, 2.5, 3);
  }

  // Floating name/ID pill above avatar
  const label = isActing ? "AI…" : isSelf ? "YOU" : `#${player.id.slice(0, 4)}`;
  ctx.font = "700 10px ui-monospace, SFMono-Regular, Menlo, monospace";
  const labelW = ctx.measureText(label).width + 12;
  const pillY = headY - 26;

  drawRoundedRect(ctx, cx - labelW / 2, pillY, labelW, 16, 8);
  ctx.fillStyle = isActing
    ? "rgba(251, 191, 36, 0.25)"
    : isSelf
    ? "rgba(15, 23, 42, 0.88)"
    : "rgba(15, 23, 42, 0.72)";
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = isActing ? "#fbbf24" : isSelf ? player.color : "rgba(148, 163, 184, 0.4)";
  ctx.stroke();

  ctx.fillStyle = isActing ? "#fde68a" : isSelf ? "#f8fafc" : "#cbd5e1";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, cx, pillY + 8.5);
}

function drawLightingAndAtmosphere(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  players: PlayerState[],
  selfId: string | null,
  bounds: ArenaBounds,
  now: number
) {
  // Subtle floating dust motes
  ctx.save();
  for (let i = 0; i < 16; i += 1) {
    const mx = ((i * 97 + now * (0.008 + (i % 3) * 0.004)) % (width - 80)) + 40;
    const my = ((i * 61 + Math.sin(now / 1400 + i) * 14) % (height - 100)) + 60;
    const alpha = 0.08 + 0.08 * Math.sin(now / 900 + i * 1.7);
    ctx.fillStyle = `rgba(255, 244, 214, ${alpha})`;
    ctx.beginPath();
    ctx.arc(mx, my, 1.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Soft warm ambient glow around each player (stronger lantern pool on self)
  const selfPlayer = selfId ? players.find((p) => p.id === selfId) : undefined;
  for (const player of players) {
    const isSelf = player.id === selfId;
    const cx = player.x + bounds.size / 2;
    const cy = player.y + bounds.size / 2;
    const radius = isSelf ? 165 : 95;
    const light = ctx.createRadialGradient(cx, cy, 8, cx, cy, radius);
    light.addColorStop(0, isSelf ? "rgba(255, 232, 179, 0.16)" : "rgba(226, 232, 240, 0.08)");
    light.addColorStop(0.5, isSelf ? "rgba(255, 218, 150, 0.06)" : "rgba(226, 232, 240, 0.02)");
    light.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = light;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  // Gentle vignette centered around self (or room center if connecting)
  const vx = selfPlayer ? selfPlayer.x + bounds.size / 2 : width / 2;
  const vy = selfPlayer ? selfPlayer.y + bounds.size / 2 : height / 2;
  const vignette = ctx.createRadialGradient(vx, vy, 130, width / 2, height / 2, 540);
  vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
  vignette.addColorStop(1, "rgba(2, 6, 23, 0.56)");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, width, height);
}

function drawInteractPrompt(
  ctx: CanvasRenderingContext2D,
  target: InteractableTarget,
  accent: AccentPalette,
  now: number
) {
  const text = "Interact [E]";
  const floatY = Math.sin(now / 260) * 2.5;
  const anchorY = target.isDoor ? target.y + 44 : target.y - 46;
  ctx.font = "700 11px ui-monospace, SFMono-Regular, Menlo, monospace";
  const textW = ctx.measureText(text).width;
  const pillW = textW + 20;
  const pillH = 24;
  const pillX = target.x - pillW / 2;
  const pillY = anchorY - pillH / 2 + floatY;

  // Soft drop shadow
  ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
  drawRoundedRect(ctx, pillX, pillY + 2, pillW, pillH, 12);
  ctx.fill();

  drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 12);
  ctx.fillStyle = "rgba(15, 23, 42, 0.96)";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = accent.primary;
  ctx.stroke();

  ctx.fillStyle = "#f8fafc";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, target.x, pillY + pillH / 2 + 0.5);
}

export function renderScene(params: {
  ctx: CanvasRenderingContext2D;
  bounds: ArenaBounds;
  gameState: GameState | null;
  players: PlayerState[];
  playerMeta: Map<string, PlayerVisualMeta>;
  selfId: string | null;
  nearestTarget: InteractableTarget | null;
  processing: ActionProcessingState;
  now: number;
}): void {
  const {
    ctx,
    bounds,
    gameState,
    players,
    playerMeta,
    selfId,
    nearestTarget,
    processing,
    now,
  } = params;

  const accent = ACCENT_PALETTE[gameState?.themeAccent ?? "cyan"];
  const { width, height } = bounds;

  ctx.fillStyle = accent.bg;
  ctx.fillRect(0, 0, width, height);

  drawTiledFloor(
    ctx,
    width,
    height,
    accent,
    gameState?.roomLabel ?? "MYSTERY CHAMBER"
  );
  drawWalls(ctx, width, height, accent);

  if (gameState) {
    drawExitDoor(
      ctx,
      gameState,
      nearestTarget?.id === gameState.exitDoor.id,
      accent,
      now
    );
  }

  // Depth-sort objects and players by their base Y coordinate for natural 2.5D overlap
  type Renderable =
    | { kind: "object"; sortY: number; obj: InteractiveObject }
    | { kind: "player"; sortY: number; player: PlayerState };

  const renderables: Renderable[] = [];
  for (const obj of gameState?.objects ?? []) {
    renderables.push({
      kind: "object",
      sortY: obj.role === "npc" ? obj.y + 18 : obj.y + obj.height / 2,
      obj,
    });
  }
  for (const player of players) {
    renderables.push({
      kind: "player",
      sortY: player.y + bounds.size,
      player,
    });
  }
  renderables.sort((a, b) => a.sortY - b.sortY);

  for (const item of renderables) {
    if (item.kind === "object") {
      const isNear = nearestTarget?.id === item.obj.id;
      if (item.obj.role === "terminal") {
        drawClueStation(ctx, item.obj, isNear, accent, now);
      } else if (item.obj.role === "safe") {
        drawSafeVault(ctx, item.obj, isNear, Boolean(gameState?.doorUnlocked), now);
      } else {
        drawNpcSprite(
          ctx,
          item.obj,
          gameState?.npcMood ?? "guarded",
          isNear,
          accent,
          now
        );
      }
    } else {
      const isSelf = item.player.id === selfId;
      const isActing = processing.active && processing.playerId === item.player.id;
      const meta = playerMeta.get(item.player.id) ?? {
        facingX: 0,
        facingY: 1,
        walkPhase: 0,
        isMoving: false,
      };
      drawPlayerAvatar(ctx, item.player, bounds, meta, isSelf, isActing, now);
    }
  }

  drawLightingAndAtmosphere(ctx, width, height, players, selfId, bounds, now);

  if (nearestTarget && !processing.active) {
    drawInteractPrompt(ctx, nearestTarget, accent, now);
  }
}
