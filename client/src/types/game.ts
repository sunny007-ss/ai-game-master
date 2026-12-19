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

export interface InteractiveObject {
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

export interface GameState {
  scenarioId: string;
  title: string;
  themeAccent: ThemeAccent;
  roomLabel: string;
  storyIntro: string;
  inventory: string[];
  doorUnlocked: boolean;
  npcMood: string;
  npcName: string;
  objects: InteractiveObject[];
  exitDoor: ExitDoor;
  narrationLog: NarrationEntry[];
}

export interface ActionProcessingState {
  active: boolean;
  kind: "action" | "scenario" | null;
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
