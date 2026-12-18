import type { LevelName } from "@/lib/types";

export const LEVEL_ORDER: LevelName[] = ["low", "moderate", "high", "severe", "no_travel"];

export const LEVEL_LABELS: Record<LevelName, string> = {
  low: "Low",
  moderate: "Moderate",
  high: "High",
  severe: "Severe",
  no_travel: "No travel",
};

export const LEVEL_COLORS: Record<LevelName, string> = {
  low: "#2e7d32",
  moderate: "#f9a825",
  high: "#ef6c00",
  severe: "#c62828",
  no_travel: "#4a148c",
};

export function levelIndex(level: LevelName): number {
  return LEVEL_ORDER.indexOf(level);
}
