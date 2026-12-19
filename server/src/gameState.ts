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

export interface InteractiveObject {
  id: "safe" | "terminal" | "vance";
  name: "Locked Safe" | "Research Terminal" | "Suspect Dr. Vance";
  role: "safe" | "terminal" | "npc";
  x: number;
  y: number;
  width: number;
  height: number;
  description: string;
}

export interface ExitDoor {
  id: "exit_door";
  name: "Exit Door";
  x: number;
  y: number;
  width: number;
  height: number;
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

export interface GameState {
  storyIntro: string;
  inventory: string[];
  doorUnlocked: boolean;
  npcMood: string;
  objects: InteractiveObject[];
  exitDoor: ExitDoor;
  narrationLog: NarrationEntry[];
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

export const INITIAL_STORY_INTRO =
  "ALERT — BIO-LAB SECTOR 7 LOCKDOWN. An automated containment seal just slammed the Exit Door shut and killed external comms. Backup O₂ is holding, and Dr. Elena Vance is the only other person inside. Search the room, inspect the Research Terminal and Locked Safe, and question Dr. Vance to unlock the Exit Door before air runs thin.";

export function createInitialGameState(): GameState {
  return {
    storyIntro: INITIAL_STORY_INTRO,
    inventory: [],
    doorUnlocked: false,
    npcMood: "guarded",
    objects: [
      {
        id: "terminal",
        name: "Research Terminal",
        role: "terminal",
        x: 165,
        y: 195,
        width: 78,
        height: 52,
        description: "Flickering diagnostic console displaying partial lockdown logs.",
      },
      {
        id: "safe",
        name: "Locked Safe",
        role: "safe",
        x: 165,
        y: 390,
        width: 64,
        height: 60,
        description: "Reinforced titanium lockbox with a 3-digit keypad.",
      },
      {
        id: "vance",
        name: "Suspect Dr. Vance",
        role: "npc",
        x: 625,
        y: 280,
        width: 52,
        height: 52,
        description: "Lead researcher clutching a scorched clipboard near the cryo bay.",
      },
    ],
    exitDoor: {
      id: "exit_door",
      name: "Exit Door",
      x: 400,
      y: 22,
      width: 140,
      height: 30,
    },
    narrationLog: [
      {
        id: "intro",
        timestamp: new Date().toISOString(),
        playerId: null,
        playerLabel: "SYSTEM",
        targetName: null,
        message: null,
        narration: INITIAL_STORY_INTRO,
        unlockedItem: null,
        doorUnlocked: false,
        npcMood: "guarded",
      },
    ],
  };
}
