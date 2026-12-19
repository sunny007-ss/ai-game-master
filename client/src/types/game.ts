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

export interface ActionProcessingState {
  active: boolean;
  playerId: string | null;
  playerLabel: string | null;
  targetName: string | null;
}

export interface InteractableTarget {
  id: string;
  name: string;
  x: number;
  y: number;
  description: string;
  isDoor?: boolean;
}
