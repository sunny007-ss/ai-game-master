import crypto from "node:crypto";
import { GoogleGenAI, Type } from "@google/genai";
import {
  DEFAULT_EXIT_GEOMETRY,
  SLOT_GEOMETRY,
  type GameMasterResponse,
  type GeneratedScenarioPayload,
  type NarrationEntry,
  type ObjectRole,
  type SecretInteractiveObject,
  type ServerScenarioState,
  type ThemeAccent,
} from "./gameState.js";

const VALID_ACCENTS: ThemeAccent[] = ["cyan", "amber", "violet", "emerald", "rose"];

export function getActiveModelName(): string {
  return process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
}

let aiClient: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is missing. Add it to server/.env and restart the server."
    );
  }
  if (!aiClient) {
    aiClient = new GoogleGenAI({ apiKey });
  }
  return aiClient;
}

const SCENARIO_SYSTEM_INSTRUCTION = `You are a creative escape-room designer generating fresh, tightly constructed 3-step cooperative mystery scenarios.

Pick a vivid, original theme that avoids any recently used titles. Great examples: haunted Victorian mansion, orbital space station, cyberpunk bank vault, deep-sea submarine brig, cursed art museum wing, steampunk clocktower, alpine research bunker, noir speakeasy cellar, alchemy conservatory, ancient desert tomb chamber, retro 1980s arcade basement.

Every scenario uses EXACTLY 3 interactive slots (one of each role):
1. role: "terminal" — The primary clue source (console, diary, ledger, telegraph, painting plaque, logbook, etc.) that gives the player the first clue/item when inspected (e.g., an encrypted note, timestamp, riddle, or evidence item).
2. role: "safe" — A locked container (safe, chest, vault box, reliquary, cryptex cabinet, fuse box, etc.) whose lock requires the clue/code revealed by the NPC (or combining clues). Opening it awards the exact winItem!
3. role: "npc" — A memorable suspect/witness/character trapped inside with a dynamic mood (e.g., guarded, suspicious, proud, anxious, superstitious). When confronted with the clue from the "terminal" or persuaded cleverly, the NPC reveals the code/item/password needed to open the "safe"!

RULES:
- Make the puzzle genuinely solvable, crisp, witty, and rewarding in 3-5 turns.
- Keep title short (2-5 words), roomLabel punchy uppercase (e.g. "CLOCKWORK // STUDY"), storyIntro atmospheric (2-3 sentences, NO spoilers, do NOT reveal the code, culprit confession, or winItem secret in storyIntro!).
- Keep each object's public description spoiler-free (1 short sentence).
- Put ALL real answers, exact codes/passwords, motives, and culprit confessions strictly in secretSolution and each object's secret field.
- Provide 2-3 short, spoiler-free suggestedPrompts per object that feel natural for that theme (never include secret codes or unrevealed names/clues in suggestedPrompts!).
- Choose themeAccent from: "cyan", "amber", "violet", "emerald", "rose" to match the vibe.`;

function buildGameMasterSystemInstruction(state: ServerScenarioState): string {
  const objectSecrets = state.objects
    .map(
      (obj) =>
        `- ${obj.name} (role: ${obj.role}): ${obj.secret}`
    )
    .join("\n");

  return `You are the AI Game Master running a cooperative Mystery Escape Room titled "${state.title}".

SETTING & INTRO:
${state.storyIntro}

HIDDEN SECRET SOLUTION (NEVER dump all at once—reveal organically as players earn clues!):
${state.secretSolution}

WIN ITEM REQUIRED FOR "${state.exitDoor.name}":
${state.winItem}

INTERACTIVE OBJECTS & SECRETS:
${objectSecrets}
- ${state.exitDoor.name} (exit): Locked until players obtain and use "${state.winItem}" (or genuinely satisfy the exact exit condition in secretSolution).

STRICT OUTPUT RULES:
- Respond ONLY with valid JSON matching the schema:
  {
    "narration": string (2-4 crisp, atmospheric sentences in the scenario's tone; include the NPC's spoken dialogue in quotes when interacting with the NPC),
    "unlockedItem": string | null (short clean item/clue name ONLY when newly earned and NOT already in inventory; otherwise null),
    "doorUnlocked": boolean (true ONLY once the exit is actually unlocked; if already true in gameState, keep it true),
    "npcMood": string (one short lowercase word describing the NPC's current mood, e.g. "guarded", "defensive", "anxious", "confessed", "cooperative", "hostile", "relieved")
  }
- Never duplicate items already in inventory.
- Never allow players to trivially skip the puzzle with a single lazy action like "open exit" without earning the required clue/key.
- Reward clever teamwork across multiple players, creative questioning, and using items already in inventory.
- Stay strictly grounded in the current gameState, secrets, and recent history.`;
}

function formatRecentHistory(entries: NarrationEntry[]): string {
  const recent = entries.slice(-10);
  if (recent.length === 0) {
    return "No actions yet.";
  }
  return recent
    .map((entry) => {
      if (!entry.targetName) {
        return `[INTRO] ${entry.narration}`;
      }
      const itemNote = entry.unlockedItem ? ` [unlocked: ${entry.unlockedItem}]` : "";
      return `[${entry.playerLabel} -> ${entry.targetName}] "${entry.message ?? ""}" => ${entry.narration}${itemNote} (mood: ${entry.npcMood})`;
    })
    .join("\n");
}

function sanitizeGameMasterResponse(
  raw: Partial<GameMasterResponse>,
  currentState: ServerScenarioState
): GameMasterResponse {
  const narration =
    typeof raw.narration === "string" && raw.narration.trim().length > 0
      ? raw.narration.trim()
      : "Silence settles over the room, waiting for your next move.";

  let unlockedItem: string | null = null;
  if (typeof raw.unlockedItem === "string") {
    const trimmed = raw.unlockedItem.trim();
    const isNullish =
      trimmed.length === 0 ||
      trimmed.toLowerCase() === "null" ||
      trimmed.toLowerCase() === "none";
    const alreadyOwned = currentState.inventory.some(
      (item) => item.toLowerCase() === trimmed.toLowerCase()
    );
    if (!isNullish && !alreadyOwned) {
      unlockedItem = trimmed;
    }
  }

  const doorUnlocked = currentState.doorUnlocked || raw.doorUnlocked === true;

  const npcMood =
    typeof raw.npcMood === "string" && raw.npcMood.trim().length > 0
      ? raw.npcMood.trim().toLowerCase().slice(0, 24)
      : currentState.npcMood;

  return {
    narration,
    unlockedItem,
    doorUnlocked,
    npcMood,
  };
}

function sanitizeAccent(value: unknown): ThemeAccent {
  if (typeof value === "string" && VALID_ACCENTS.includes(value as ThemeAccent)) {
    return value as ThemeAccent;
  }
  return "violet";
}

function normalizeScenarioObjects(
  rawObjects: GeneratedScenarioPayload["objects"]
): SecretInteractiveObject[] {
  const roles: ObjectRole[] = ["terminal", "safe", "npc"];
  const byRole = new Map<ObjectRole, GeneratedScenarioPayload["objects"][number]>();

  if (Array.isArray(rawObjects)) {
    for (const item of rawObjects) {
      if (item && roles.includes(item.role) && !byRole.has(item.role)) {
        byRole.set(item.role, item);
      }
    }
  }

  const fallbackMeta: Record<
    ObjectRole,
    { name: string; description: string; secret: string; suggestedPrompts: string[] }
  > = {
    terminal: {
      name: "Clue Ledger",
      description: "A worn record holding fragments of what happened.",
      secret: "Reveals a hidden clue pointing toward the suspect.",
      suggestedPrompts: ["Inspect the entries closely", "Check the last timestamp"],
    },
    safe: {
      name: "Locked Box",
      description: "A sealed container waiting for the right code.",
      secret: "Opens once the player learns the secret code from the suspect.",
      suggestedPrompts: ["Inspect the locking mechanism", "Look for scratches or hints"],
    },
    npc: {
      name: "Trapped Suspect",
      description: "Someone who clearly knows more than they are saying.",
      secret: "Holds the code to the Locked Box and confesses when confronted with clues.",
      suggestedPrompts: ["Ask what happened here", "Ask how to get out"],
    },
  };

  return roles.map((role) => {
    const picked = byRole.get(role) ?? fallbackMeta[role];
    const prompts = Array.isArray(picked.suggestedPrompts)
      ? picked.suggestedPrompts
          .filter((p): p is string => typeof p === "string" && p.trim().length > 0)
          .map((p) => p.trim().slice(0, 70))
          .slice(0, 3)
      : fallbackMeta[role].suggestedPrompts;

    return {
      id: role,
      role,
      name: (picked.name || fallbackMeta[role].name).trim().slice(0, 36),
      description: (picked.description || fallbackMeta[role].description).trim().slice(0, 140),
      secret: (picked.secret || fallbackMeta[role].secret).trim(),
      suggestedPrompts: prompts.length > 0 ? prompts : fallbackMeta[role].suggestedPrompts,
      ...SLOT_GEOMETRY[role],
    };
  });
}

export async function generateNewScenario(
  recentTitles: string[] = []
): Promise<ServerScenarioState> {
  const ai = getClient();
  const avoidList =
    recentTitles.length > 0
      ? `Avoid repeating these recent scenarios/themes: ${recentTitles.join(", ")}.`
      : "Pick a creative theme different from Bio-Lab Sector 7 Lockdown.";

  const response = await ai.models.generateContent({
    model: getActiveModelName(),
    contents: `${avoidList}
Generate a brand-new, clever, self-contained mystery escape room scenario with 3 distinct interactive elements (one "terminal", one "safe", one "npc"), a clear secretSolution, and a compelling winItem.`,
    config: {
      systemInstruction: SCENARIO_SYSTEM_INSTRUCTION,
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          themeAccent: {
            type: Type.STRING,
            enum: ["cyan", "amber", "violet", "emerald", "rose"],
          },
          roomLabel: { type: Type.STRING },
          storyIntro: { type: Type.STRING },
          secretSolution: { type: Type.STRING },
          winItem: { type: Type.STRING },
          startingNpcMood: { type: Type.STRING },
          exitDoorName: { type: Type.STRING },
          exitDoorDescription: { type: Type.STRING },
          objects: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                role: { type: Type.STRING, enum: ["terminal", "safe", "npc"] },
                name: { type: Type.STRING },
                description: { type: Type.STRING },
                secret: { type: Type.STRING },
                suggestedPrompts: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: ["role", "name", "description", "secret", "suggestedPrompts"],
            },
          },
        },
        required: [
          "title",
          "themeAccent",
          "roomLabel",
          "storyIntro",
          "secretSolution",
          "winItem",
          "startingNpcMood",
          "exitDoorName",
          "exitDoorDescription",
          "objects",
        ],
      },
      temperature: 1.0,
    },
  });

  const text = response.text?.trim();
  if (!text) {
    throw new Error("Gemini returned an empty scenario response.");
  }

  let parsed: GeneratedScenarioPayload;
  try {
    parsed = JSON.parse(text) as GeneratedScenarioPayload;
  } catch {
    throw new Error(`Gemini returned invalid scenario JSON: ${text.slice(0, 200)}`);
  }

  const title = (parsed.title || "Untitled Mystery").trim().slice(0, 60);
  const storyIntro =
    (parsed.storyIntro || "You wake up trapped inside a sealed chamber with one way out.").trim();
  const npcMood =
    (parsed.startingNpcMood || "guarded").trim().toLowerCase().slice(0, 24);
  const scenarioId = crypto.randomUUID();

  return {
    scenarioId,
    title,
    themeAccent: sanitizeAccent(parsed.themeAccent),
    roomLabel: (parsed.roomLabel || title).trim().toUpperCase().slice(0, 28),
    storyIntro,
    secretSolution: (parsed.secretSolution || "").trim(),
    winItem: (parsed.winItem || "Master Key").trim().slice(0, 48),
    inventory: [],
    doorUnlocked: false,
    npcMood,
    objects: normalizeScenarioObjects(parsed.objects),
    exitDoor: {
      ...DEFAULT_EXIT_GEOMETRY,
      name: (parsed.exitDoorName || "Exit Door").trim().slice(0, 28),
      description: (
        parsed.exitDoorDescription || "A sealed exit guarding your escape."
      )
        .trim()
        .slice(0, 140),
    },
    narrationLog: [
      {
        id: `intro-${scenarioId}`,
        timestamp: new Date().toISOString(),
        playerId: null,
        playerLabel: "SYSTEM",
        targetName: null,
        message: null,
        narration: storyIntro,
        unlockedItem: null,
        doorUnlocked: false,
        npcMood,
      },
    ],
  };
}

export async function askGameMaster(params: {
  gameState: ServerScenarioState;
  playerId: string;
  playerLabel: string;
  targetName: string;
  message: string;
}): Promise<GameMasterResponse> {
  const { gameState, playerId, playerLabel, targetName, message } = params;
  const ai = getClient();

  const stateSnapshot = {
    title: gameState.title,
    inventory: gameState.inventory,
    doorUnlocked: gameState.doorUnlocked,
    npcMood: gameState.npcMood,
    winItem: gameState.winItem,
    objects: [
      ...gameState.objects.map((o) => ({ name: o.name, role: o.role, x: o.x, y: o.y })),
      { name: gameState.exitDoor.name, role: "exit", x: gameState.exitDoor.x, y: gameState.exitDoor.y },
    ],
  };

  const prompt = `CURRENT GAME STATE:
${JSON.stringify(stateSnapshot, null, 2)}

RECENT ACTION HISTORY:
${formatRecentHistory(gameState.narrationLog)}

LATEST PLAYER ACTION:
- Player: ${playerLabel} (socket: ${playerId})
- Target: ${targetName}
- Message / Action: ${message}

Return the JSON outcome for this action.`;

  const response = await ai.models.generateContent({
    model: getActiveModelName(),
    contents: prompt,
    config: {
      systemInstruction: buildGameMasterSystemInstruction(gameState),
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          narration: { type: Type.STRING },
          unlockedItem: { type: Type.STRING, nullable: true },
          doorUnlocked: { type: Type.BOOLEAN },
          npcMood: { type: Type.STRING },
        },
        required: ["narration", "unlockedItem", "doorUnlocked", "npcMood"],
      },
      temperature: 0.7,
    },
  });

  const text = response.text?.trim();
  if (!text) {
    throw new Error("Gemini returned an empty response.");
  }

  let parsed: Partial<GameMasterResponse>;
  try {
    parsed = JSON.parse(text) as Partial<GameMasterResponse>;
  } catch {
    throw new Error(`Gemini returned non-JSON text: ${text.slice(0, 200)}`);
  }

  return sanitizeGameMasterResponse(parsed, gameState);
}
