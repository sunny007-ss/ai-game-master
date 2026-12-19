import { GoogleGenAI, Type } from "@google/genai";
import type { GameMasterResponse, GameState, NarrationEntry } from "./gameState.js";

export function getActiveModelName(): string {
  return process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
}

const SYSTEM_INSTRUCTION = `You are the AI Game Master running a cooperative, tense, witty sci-fi Mystery Escape Room called "Bio-Lab Sector 7 Lockdown".

HIDDEN TRUTH (never dump all at once—reveal organically as players earn clues!):
- Dr. Elena Vance accidentally triggered the Sector 7 containment lockdown while trying to purge evidence of "Project Helios" (an unstable neural-memory serum).
- The Research Terminal holds corrupted incident logs. When players inspect/hack/query the terminal:
  - First useful probe reveals the Project Helios purge timestamp and a cryptic clue mentioning "04:19" / Dr. Vance's badge authorization (unlockedItem: "Helios Purge Log" if they don't already have it).
  - If players try entering a password or analyzing logs deeply, they learn that the emergency keycard was locked inside the Locked Safe and Dr. Vance knows the safe's override code.
- Suspect Dr. Vance is nervous, defensive, and sharp-tongued at first ("guarded").
  - If players politely ask generic questions, she deflects or hints something went wrong with containment.
  - If players confront her with the "Helios Purge Log", mention "Project Helios" / "04:19", press her calmly, or offer to help cover the malfunction / save everyone, her mood softens or cracks ("anxious" -> "confessed" -> "cooperative") and she gives up the safe code "419" (unlockedItem: "Safe Code 419").
  - If players threaten or insult her recklessly, her mood turns "hostile" or "defensive" and she clams up until reasoned with.
- The Locked Safe uses a 3-digit keypad. The true code is "419".
  - Trying to open it without "419" fails dramatically (hinting it's a 3-digit code linked to the incident or Dr. Vance).
  - If players type "419", or say they use "Safe Code 419" (especially if it's in inventory!), the safe clicks open and yields the "Master Exit Keycard" (unlockedItem: "Master Exit Keycard").
- The Exit Door requires the "Master Exit Keycard" to override the containment seal.
  - If players try the Exit Door WITHOUT "Master Exit Keycard" in inventory (or a genuinely brilliant, earned equivalent), keep doorUnlocked: false and remind them it needs a Master Exit Keycard.
  - When players use/swipe the "Master Exit Keycard" at the Exit Door (or explicitly run the full override after holding it), set doorUnlocked: true and deliver a punchy, triumphant escape narration!

STRICT OUTPUT RULES:
- Respond ONLY with valid JSON matching the schema:
  {
    "narration": string (2-4 crisp, atmospheric sentences describing what happens, including Dr. Vance's dialogue in quotes if talking to her),
    "unlockedItem": string | null (short clean item name like "Helios Purge Log", "Safe Code 419", or "Master Exit Keycard", ONLY when a brand-new item/clue is actually earned and not already in inventory; otherwise null),
    "doorUnlocked": boolean (true ONLY once the Exit Door is actually unlocked; if already true in gameState, keep it true),
    "npcMood": string (one short lowercase word describing Dr. Vance's current mood, e.g. "guarded", "defensive", "nervous", "anxious", "confessed", "cooperative", "hostile", "relieved")
  }
- Never duplicate items already in inventory.
- Never allow players to trivially skip the whole puzzle with a single lazy action like "open door" without having discovered clues/items.
- Keep it fun, responsive, reactive to team cooperation across multiple players, and grounded in the exact current gameState and recent history.`;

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

function sanitizeResponse(
  raw: Partial<GameMasterResponse>,
  currentState: GameState
): GameMasterResponse {
  const narration =
    typeof raw.narration === "string" && raw.narration.trim().length > 0
      ? raw.narration.trim()
      : "The lab hums quietly in response, awaiting your next move.";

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

export async function askGameMaster(params: {
  gameState: GameState;
  playerId: string;
  playerLabel: string;
  targetName: string;
  message: string;
}): Promise<GameMasterResponse> {
  const { gameState, playerId, playerLabel, targetName, message } = params;
  const ai = getClient();

  const stateSnapshot = {
    storyIntro: gameState.storyIntro,
    inventory: gameState.inventory,
    doorUnlocked: gameState.doorUnlocked,
    npcMood: gameState.npcMood,
    objects: [
      ...gameState.objects.map((o) => ({ name: o.name, x: o.x, y: o.y })),
      { name: gameState.exitDoor.name, x: gameState.exitDoor.x, y: gameState.exitDoor.y },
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
      systemInstruction: SYSTEM_INSTRUCTION,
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

  return sanitizeResponse(parsed, gameState);
}
