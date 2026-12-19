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

export type ObjectRole = "terminal" | "safe" | "npc";
export type ThemeAccent = "cyan" | "amber" | "violet" | "emerald" | "rose";

export interface PublicInteractiveObject {
  id: ObjectRole;
  name: string;
  role: ObjectRole;
  x: number;
  y: number;
  width: number;
  height: number;
  description: string;
  suggestedPrompts: string[];
}

export interface SecretInteractiveObject extends PublicInteractiveObject {
  secret: string;
}

export interface ExitDoor {
  id: "exit_door";
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  description: string;
}

export interface NarrationEntry {
  id: string;
  timestamp: string;
  playerId: string | null;
  playerLabel: string;
  targetName: string | null;
  message: string | null;
  narration: string;
  unlockedItem: string | null;
  doorUnlocked: boolean;
  npcMood: string;
}

/** Public state safe to broadcast to all clients (no secrets!). */
export interface PublicGameState {
  scenarioId: string;
  title: string;
  themeAccent: ThemeAccent;
  roomLabel: string;
  storyIntro: string;
  inventory: string[];
  doorUnlocked: boolean;
  npcMood: string;
  npcName: string;
  objects: PublicInteractiveObject[];
  exitDoor: ExitDoor;
  narrationLog: NarrationEntry[];
}

/** Server-only state including secretSolution, winItem, and per-object secrets. */
export interface ServerScenarioState {
  scenarioId: string;
  title: string;
  themeAccent: ThemeAccent;
  roomLabel: string;
  storyIntro: string;
  secretSolution: string;
  winItem: string;
  inventory: string[];
  doorUnlocked: boolean;
  npcMood: string;
  objects: SecretInteractiveObject[];
  exitDoor: ExitDoor;
  narrationLog: NarrationEntry[];
}

export interface GeneratedScenarioPayload {
  title: string;
  themeAccent: ThemeAccent;
  roomLabel: string;
  storyIntro: string;
  secretSolution: string;
  winItem: string;
  startingNpcMood: string;
  exitDoorName: string;
  exitDoorDescription: string;
  objects: Array<{
    role: ObjectRole;
    name: string;
    description: string;
    secret: string;
    suggestedPrompts: string[];
  }>;
}

export interface GameMasterResponse {
  narration: string;
  unlockedItem: string | null;
  doorUnlocked: boolean;
  npcMood: string;
}

export const ARENA: ArenaBounds = {
  width: 800,
  height: 520,
  size: 36,
};

export const INTERACTION_RADIUS = 96;

export const SLOT_GEOMETRY: Record<
  ObjectRole,
  { x: number; y: number; width: number; height: number }
> = {
  terminal: { x: 165, y: 195, width: 78, height: 52 },
  safe: { x: 165, y: 390, width: 64, height: 60 },
  npc: { x: 625, y: 280, width: 52, height: 52 },
};

export const DEFAULT_EXIT_GEOMETRY = {
  id: "exit_door" as const,
  x: 400,
  y: 22,
  width: 140,
  height: 30,
};

/** Strip all secrets before sending state over the wire or via /state. */
export function toPublicGameState(state: ServerScenarioState): PublicGameState {
  const npc = state.objects.find((o) => o.role === "npc");
  return {
    scenarioId: state.scenarioId,
    title: state.title,
    themeAccent: state.themeAccent,
    roomLabel: state.roomLabel,
    storyIntro: state.storyIntro,
    inventory: [...state.inventory],
    doorUnlocked: state.doorUnlocked,
    npcMood: state.npcMood,
    npcName: npc?.name ?? "Suspect",
    objects: state.objects.map(({ secret: _secret, ...pub }) => ({
      ...pub,
      suggestedPrompts: [...pub.suggestedPrompts],
    })),
    exitDoor: { ...state.exitDoor },
    narrationLog: state.narrationLog.map((entry) => ({ ...entry })),
  };
}

export function createInitialScenario(): ServerScenarioState {
  const storyIntro =
    "ALERT — BIO-LAB SECTOR 7 LOCKDOWN. An automated containment seal just slammed the Exit Door shut and killed external comms. Backup O₂ is holding, and Dr. Elena Vance is the only other person inside. Search the room, inspect the Research Terminal and Locked Safe, and question Dr. Vance to unlock the Exit Door before air runs thin.";

  return {
    scenarioId: "default-sector-7",
    title: "Bio-Lab Sector 7 Lockdown",
    themeAccent: "cyan",
    roomLabel: "BIO-LAB // SECTOR 07",
    storyIntro,
    secretSolution:
      "Dr. Elena Vance accidentally triggered the lockdown while trying to purge evidence of 'Project Helios' (an unstable neural-memory serum). Inspecting the Research Terminal reveals the 'Helios Purge Log' with timestamp 04:19 under Dr. Vance's badge. Confronting or reasoning with Dr. Vance using Project Helios / 04:19 makes her confess 'Safe Code 419'. Entering '419' on the Locked Safe unlocks 'Master Exit Keycard'. Using 'Master Exit Keycard' at the Exit Door unlocks the exit (doorUnlocked: true).",
    winItem: "Master Exit Keycard",
    inventory: [],
    doorUnlocked: false,
    npcMood: "guarded",
    objects: [
      {
        id: "terminal",
        role: "terminal",
        name: "Research Terminal",
        ...SLOT_GEOMETRY.terminal,
        description: "Flickering diagnostic console displaying partial lockdown logs.",
        secret:
          "Contains the corrupted 'Helios Purge Log' showing Dr. Vance authorized a manual purge at 04:19. Award 'Helios Purge Log' when inspected closely.",
        suggestedPrompts: [
          "Inspect the latest lockdown logs",
          "Check who triggered the seal",
          "Scan for emergency override notes",
        ],
      },
      {
        id: "safe",
        role: "safe",
        name: "Locked Safe",
        ...SLOT_GEOMETRY.safe,
        description: "Reinforced titanium lockbox with a 3-digit keypad.",
        secret:
          "Requires code '419' (or 'Safe Code 419'). Opening it yields the win item 'Master Exit Keycard'.",
        suggestedPrompts: [
          "Examine the keypad closely",
          "Check for fingerprints on the dial",
          "Test the latch and listen for clues",
        ],
      },
      {
        id: "npc",
        role: "npc",
        name: "Suspect Dr. Vance",
        ...SLOT_GEOMETRY.npc,
        description: "Lead researcher clutching a scorched clipboard near the cryo bay.",
        secret:
          "Knows the safe code is 419 and hides that she triggered the lockdown to erase Project Helios. Starts guarded; if confronted with 'Helios Purge Log' / 'Project Helios' / '04:19' or reassured calmly, she confesses and gives 'Safe Code 419'.",
        suggestedPrompts: [
          "What happened when the lockdown started?",
          "Are you hiding something about the breach?",
          "How do we get the Exit Door open?",
        ],
      },
    ],
    exitDoor: {
      ...DEFAULT_EXIT_GEOMETRY,
      name: "Exit Door",
      description: "Sealed blast door. Requires a high-clearance override to open.",
    },
    narrationLog: [
      {
        id: "intro",
        timestamp: new Date().toISOString(),
        playerId: null,
        playerLabel: "SYSTEM",
        targetName: null,
        message: null,
        narration: storyIntro,
        unlockedItem: null,
        doorUnlocked: false,
        npcMood: "guarded",
      },
    ],
  };
}
