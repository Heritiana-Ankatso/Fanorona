/** Strength levels offered in the app: the engine's levels 1-10 (engine/README.md). Names are a guess. */
export const LEVEL_NAMES = [
  'Beginner', 'Novice', 'Casual', 'Learner', 'Club',
  'Strong club', 'Expert', 'Master', 'Grandmaster', 'Maximum',
] as const;

export const levelName = (level: number): string => LEVEL_NAMES[Math.min(10, Math.max(1, level)) - 1];
