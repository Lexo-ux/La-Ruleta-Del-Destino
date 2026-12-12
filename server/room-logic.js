/**
 * Pure room logic for the shared wheel. Used by the Vercel function
 * (`api/room.js`) and by the Vite dev middleware, so both behave the same.
 * Supports weighted options, game modes (classic / royale / dramatic),
 * visual themes, and full backward compatibility with legacy string arrays.
 */

import {
  DEFAULT_THEME_ID,
  getThemeSlicePalette,
  resolveThemeId,
} from '../src/utils/themes.js';
import {
  clampWeight,
  computeSliceLayout,
  GAME_MODES,
  MAX_LABEL,
  MAX_OPTIONS,
  normalizeAngle,
  normalizeOptions,
  pickWeightedSpinTarget,
} from '../src/utils/wheel-math.js';

export const DEFAULT_OPTIONS = [
  { label: 'Valorant', weight: 1 },
  { label: 'Minecraft', weight: 1 },
  { label: 'Película', weight: 1 },
  { label: 'Reto de Voz', weight: 1 },
];

const MAX_HISTORY = 15;

function randomUnit() {
  const arr = new Uint32Array(1);
  globalThis.crypto.getRandomValues(arr);
  return arr[0] / 4294967296;
}

function sanitizeGameMode(mode) {
  return mode && Object.prototype.hasOwnProperty.call(GAME_MODES, mode) ? mode : 'classic';
}

function sanitizeThemeId(themeId) {
  return resolveThemeId(themeId);
}

export const OPTION_EDIT_ACTIONS = new Set([
  'ADD_OPTION',
  'REMOVE_OPTION',
  'UPDATE_OPTION',
  'SET_WEIGHT',
  'SET_OPTIONS',
  'LOAD_PRESET',
  'REMOVE_WINNER_NOW',
]);

export function createRoom() {
  return {
    version: 1,
    seeded: false,
    hostClientId: null,
    hostOnlyOptions: false,
    options: DEFAULT_OPTIONS.map((o) => ({ ...o })),
    removeWinner: false,
    gameMode: 'classic',
    themeId: DEFAULT_THEME_ID,
    royaleRound: 0,
    history: [],
    rotation: 0,
    spin: null,
  };
}

export function isHostClient(room, actorClientId) {
  return Boolean(room && actorClientId && room.hostClientId === actorClientId);
}

export function canEditOptions(room, actorClientId) {
  if (!room || !room.hostOnlyOptions) return true;
  if (!room.hostClientId) return true;
  return isHostClient(room, actorClientId);
}

/**
 * Ensures every active room has a live initiator/host.
 * Assigns the first arriving participant as host, and promotes another active
 * participant only if the original host has left the room.
 */
export function reconcileRoomHost(room, actorClientId, activeClientIds = null) {
  if (!room) return false;

  if (room.hostClientId && Array.isArray(activeClientIds) && activeClientIds.length > 0) {
    if (!activeClientIds.includes(room.hostClientId)) {
      const nextHost =
        actorClientId && activeClientIds.includes(actorClientId)
          ? actorClientId
          : activeClientIds[0];
      if (nextHost && nextHost !== room.hostClientId) {
        room.hostClientId = nextHost;
        return true;
      }
    }
  }

  if (!room.hostClientId && actorClientId) {
    room.hostClientId = actorClientId;
    return true;
  }

  return false;
}

/**
 * Applies the end of a finished spin (history, elimination / Royale champion, final angle).
 * Returns true when the room changed.
 */
export function finalizeSpinIfDone(room, now) {
  const spin = room.spin;
  if (!spin || now < spin.startedAt + spin.duration) return false;

  room.rotation = normalizeAngle(spin.targetRotation);
  const shouldEliminate = room.gameMode === 'royale' || room.removeWinner;
  let removed = false;
  let champion = null;

  if (
    shouldEliminate &&
    spin.winner.index >= 0 &&
    spin.winner.index < room.options.length &&
    room.options[spin.winner.index]?.label === spin.winner.label
  ) {
    room.options.splice(spin.winner.index, 1);
    removed = true;
  }

  if (room.gameMode === 'royale') {
    room.royaleRound = (room.royaleRound || 0) + 1;
    if (room.options.length === 1) {
      const survivor = room.options[0];
      const survivorPalette = getThemeSlicePalette(room.themeId, 0, 1);
      champion = {
        label: survivor.label,
        color: survivorPalette.bg,
        weight: survivor.weight,
      };
    }
  }

  room.history.unshift({
    label: champion ? champion.label : spin.winner.label,
    color: champion ? champion.color : spin.winner.color,
    probability: champion ? 100 : spin.winner.probability,
    eliminatedLabel: champion ? spin.winner.label : undefined,
    isChampion: Boolean(champion),
    mode: room.gameMode,
    at: spin.startedAt + spin.duration,
  });
  room.history = room.history.slice(0, MAX_HISTORY);

  room.spin = null;
  return true;
}

function startSpin(room, now) {
  const cleanOptions = normalizeOptions(room.options);
  room.options = cleanOptions;
  const count = cleanOptions.length;
  if (count < 2) return false;

  const dramatic = room.gameMode === 'dramatic';
  const startRotation = normalizeAngle(room.rotation);
  const result = pickWeightedSpinTarget(startRotation, cleanOptions, {
    dramatic,
    randomUnit,
  });
  if (!result) return false;

  const palette = getThemeSlicePalette(room.themeId, result.winnerIndex, count);
  const layout = computeSliceLayout(cleanOptions);
  const chosenSlice = layout[result.winnerIndex];

  room.spin = {
    startRotation: result.startRotation,
    targetRotation: result.targetRotation,
    duration: result.duration,
    dramatic,
    startedAt: now,
    winner: {
      index: result.winnerIndex,
      label: chosenSlice.label,
      weight: chosenSlice.weight,
      probability: chosenSlice.probability,
      color: palette.bg,
    },
  };
  return true;
}

/**
 * Applies a client action to the room. Returns true when the room changed.
 */
export function applyAction(room, action, now, actorClientId = null) {
  if (!action || typeof action.type !== 'string') return false;

  if (!room.hostClientId && actorClientId) {
    room.hostClientId = actorClientId;
  }

  if (action.type === 'HELLO') {
    if (room.seeded) return false;
    room.seeded = true;
    if (room.spin) return true;
    const options = normalizeOptions(action.options);
    if (options.length > 0) room.options = options;
    if (typeof action.removeWinner === 'boolean') room.removeWinner = action.removeWinner;
    if (typeof action.hostOnlyOptions === 'boolean') {
      room.hostOnlyOptions = action.hostOnlyOptions;
    }
    if (typeof action.gameMode === 'string') room.gameMode = sanitizeGameMode(action.gameMode);
    if (typeof action.themeId === 'string') room.themeId = sanitizeThemeId(action.themeId);
    return true;
  }

  room.seeded = true;

  if (action.type === 'TOGGLE_HOST_ONLY_OPTIONS') {
    // Only the room initiator (host) may lock or unlock option editing.
    if (room.hostClientId && actorClientId !== room.hostClientId) {
      return false;
    }
    const nextValue =
      typeof action.value === 'boolean' ? action.value : !room.hostOnlyOptions;
    if (Boolean(room.hostOnlyOptions) === nextValue) return false;
    room.hostOnlyOptions = nextValue;
    return true;
  }

  if (action.type === 'SPIN') {
    if (room.spin) return false;
    return startSpin(room, now);
  }

  if (action.type === 'CLEAR_HISTORY') {
    room.history = [];
    return true;
  }

  if (action.type === 'SET_THEME') {
    const nextTheme = sanitizeThemeId(action.themeId);
    if (room.themeId === nextTheme) return false;
    room.themeId = nextTheme;
    return true;
  }

  // Everything below edits options or mode: not allowed mid-spin.
  if (room.spin) return false;

  // Enforce server-side host-only option editing lock when enabled.
  if (OPTION_EDIT_ACTIONS.has(action.type) && !canEditOptions(room, actorClientId)) {
    return false;
  }

  switch (action.type) {
    case 'ADD_OPTION': {
      const rawLabel =
        typeof action.option === 'string'
          ? action.option
          : typeof action.label === 'string'
            ? action.label
            : '';
      const clean = rawLabel.trim().slice(0, MAX_LABEL);
      if (!clean || room.options.length >= MAX_OPTIONS) return false;
      room.options.push({
        label: clean,
        weight: clampWeight(action.weight ?? 1),
      });
      return true;
    }
    case 'REMOVE_OPTION': {
      const idx = Number(action.index);
      if (!Number.isInteger(idx) || idx < 0 || idx >= room.options.length) return false;
      room.options.splice(idx, 1);
      return true;
    }
    case 'UPDATE_OPTION': {
      const idx = Number(action.index);
      if (!Number.isInteger(idx) || idx < 0 || idx >= room.options.length) return false;
      const clean =
        typeof action.label === 'string' ? action.label.trim().slice(0, MAX_LABEL) : '';
      if (!clean || room.options[idx].label === clean) return false;
      room.options[idx] = { ...room.options[idx], label: clean };
      return true;
    }
    case 'SET_WEIGHT': {
      const idx = Number(action.index);
      if (!Number.isInteger(idx) || idx < 0 || idx >= room.options.length) return false;
      const nextWeight = clampWeight(action.weight);
      if (room.options[idx].weight === nextWeight) return false;
      room.options[idx] = { ...room.options[idx], weight: nextWeight };
      return true;
    }
    case 'SET_OPTIONS': {
      if (!Array.isArray(action.options)) return false;
      room.options = normalizeOptions(action.options);
      room.royaleRound = 0;
      return true;
    }
    case 'LOAD_PRESET': {
      if (!Array.isArray(action.options)) return false;
      room.options = normalizeOptions(action.options);
      if (typeof action.gameMode === 'string') {
        room.gameMode = sanitizeGameMode(action.gameMode);
      }
      room.royaleRound = 0;
      return true;
    }
    case 'SET_MODE': {
      const nextMode = sanitizeGameMode(action.gameMode);
      if (room.gameMode === nextMode) return false;
      room.gameMode = nextMode;
      if (nextMode === 'royale') {
        room.royaleRound = 0;
      }
      return true;
    }
    case 'TOGGLE_REMOVE_WINNER': {
      room.removeWinner =
        typeof action.value === 'boolean' ? action.value : !room.removeWinner;
      return true;
    }
    case 'REMOVE_WINNER_NOW': {
      const idx = Number(action.index);
      if (
        Number.isInteger(idx) &&
        idx >= 0 &&
        idx < room.options.length &&
        (!action.label || room.options[idx]?.label === action.label)
      ) {
        room.options.splice(idx, 1);
        return true;
      }
      if (typeof action.label === 'string') {
        const fallbackIdx = room.options.findIndex((opt) => opt.label === action.label);
        if (fallbackIdx !== -1) {
          room.options.splice(fallbackIdx, 1);
          return true;
        }
      }
      return false;
    }
    default:
      return false;
  }
}

export function toClientState(room, participants, actorClientId = null) {
  // Never expose raw hostClientId to clients; compute boolean isHost per caller.
  return {
    options: normalizeOptions(room.options),
    removeWinner: Boolean(room.removeWinner),
    hostOnlyOptions: Boolean(room.hostOnlyOptions),
    isHost: Boolean(actorClientId && room.hostClientId && room.hostClientId === actorClientId),
    gameMode: sanitizeGameMode(room.gameMode),
    themeId: sanitizeThemeId(room.themeId),
    royaleRound: Number(room.royaleRound) || 0,
    history: room.history,
    rotation: room.rotation,
    participants,
    spin: room.spin,
  };
}
