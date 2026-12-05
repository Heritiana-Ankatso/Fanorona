/** Display and sound preferences, kept on this device apart from the game. */
export interface Prefs {
  /** Mark movable stones and legal destinations. */
  hints: boolean;
  lastMove: boolean;
  coords: boolean;
  sound: boolean;
  haptics: boolean;
  anim: 'slow' | 'normal' | 'fast' | 'off';
  theme: 'system' | 'light' | 'dark';
  /** Android app: look for a newer release when the app starts. */
  autoUpdate: boolean;
}

export const DEFAULT_PREFS: Prefs = {
  hints: true,
  lastMove: true,
  coords: true,
  sound: true,
  haptics: true,
  anim: 'normal',
  theme: 'system',
  autoUpdate: true,
};

/** Pause per step when the computer's move is shown. */
export const ANIM_MS: Record<Prefs['anim'], number> = { slow: 700, normal: 420, fast: 220, off: 0 };

const KEY = 'fanorona.prefs.v1';

export function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<Prefs>) };
  } catch {
    /* storage unavailable or broken: use defaults */
  }
  return { ...DEFAULT_PREFS };
}

export function savePrefs(p: Prefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage unavailable */
  }
}

const THEME_BG = { light: '#f4ede2', dark: '#14100c' };

export function applyTheme(p: Prefs): void {
  const root = document.documentElement;
  if (p.theme === 'system') delete root.dataset.theme;
  else root.dataset.theme = p.theme;
  const metas = document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]');
  for (const m of metas) {
    const scheme = m.media.includes('dark') ? 'dark' : 'light';
    m.content = THEME_BG[p.theme === 'system' ? scheme : p.theme];
  }
}
