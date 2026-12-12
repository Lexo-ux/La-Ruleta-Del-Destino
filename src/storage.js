import { DEFAULT_THEME_ID, resolveThemeId } from './utils/themes.js';
import { GAME_MODES, normalizeOptions } from './utils/wheel-math.js';

const STORAGE_KEY = 'ruleta_del_destino_v3';
const LEGACY_KEY = 'ruleta_del_destino_v2';

export const DEFAULT_OPTIONS = [
  { label: 'Valorant', weight: 1 },
  { label: 'Minecraft', weight: 1 },
  { label: 'Película', weight: 1 },
  { label: 'Reto de Voz', weight: 1 },
];

const DEFAULT_STATE = {
  options: DEFAULT_OPTIONS.map((o) => ({ ...o })),
  history: [],
  eliminationMode: false,
  hostOnlyOptions: false,
  gameMode: 'classic',
  themeId: DEFAULT_THEME_ID,
  royaleRound: 0,
  muted: false,
};

export function loadState() {
  try {
    const raw =
      window.localStorage.getItem(STORAGE_KEY) ||
      window.localStorage.getItem(LEGACY_KEY);

    if (!raw) {
      return {
        ...DEFAULT_STATE,
        options: DEFAULT_OPTIONS.map((o) => ({ ...o })),
        history: [],
      };
    }

    const parsed = JSON.parse(raw);
    const rawOptions = Array.isArray(parsed.options)
      ? normalizeOptions(parsed.options)
      : DEFAULT_OPTIONS.map((o) => ({ ...o }));
    const isLegacyPlaceholder =
      !window.localStorage.getItem(STORAGE_KEY) &&
      rawOptions.length === 4 &&
      rawOptions.every((o, i) => o.label === `Opción ${i + 1}` && o.weight === 1);
    const options = isLegacyPlaceholder
      ? DEFAULT_OPTIONS.map((o) => ({ ...o }))
      : rawOptions;

    const history = Array.isArray(parsed.history)
      ? parsed.history
          .filter(
            (entry) =>
              entry &&
              typeof entry.label === 'string' &&
              typeof entry.color === 'string'
          )
          .slice(0, 15)
      : [];

    const gameMode =
      typeof parsed.gameMode === 'string' &&
      Object.prototype.hasOwnProperty.call(GAME_MODES, parsed.gameMode)
        ? parsed.gameMode
        : 'classic';

    const themeId = resolveThemeId(parsed.themeId);

    return {
      options,
      history,
      eliminationMode: Boolean(parsed.eliminationMode),
      hostOnlyOptions: Boolean(parsed.hostOnlyOptions),
      gameMode,
      themeId,
      royaleRound: 0,
      muted: Boolean(parsed.muted),
    };
  } catch {
    return {
      ...DEFAULT_STATE,
      options: DEFAULT_OPTIONS.map((o) => ({ ...o })),
      history: [],
    };
  }
}

export function saveState(state) {
  try {
    const payload = {
      options: normalizeOptions(state.options),
      history: Array.isArray(state.history) ? state.history.slice(0, 15) : [],
      eliminationMode: Boolean(state.eliminationMode),
      hostOnlyOptions: Boolean(state.hostOnlyOptions),
      gameMode: state.gameMode || 'classic',
      themeId: state.themeId || DEFAULT_THEME_ID,
      muted: Boolean(state.muted),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage errors inside restricted iframe contexts
  }
}
