import '@fontsource/cinzel/600.css';
import '@fontsource/cinzel/700.css';
import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/600.css';

import victoryCrestUrl from './assets/images/victory_crest_emblem_1797036340935.jpg';

import { initDiscordEnvironment } from './discord.js';
import { RoomSyncClient } from './sync.js';
import { SoundEngine } from './audio.js';
import { ConfettiCannon } from './confetti.js';
import { StageFxEngine } from './stage-fx.js';
import { RouletteWheel } from './wheel.js';
import { ArcadeWheel3D } from './arcade-wheel-3d.js';
import {
  compute3DTilt,
  computeChargeLevel,
  getChargeTier,
} from './utils/anime-fx-logic.js';
import { DEFAULT_OPTIONS, loadState, saveState } from './storage.js';
import {
  DEFAULT_THEME_ID,
  getTheme,
  getThemeSlicePalette,
  THEME_LIST,
} from './utils/themes.js';
import { getThemeBackdropUrl } from './utils/theme-assets.js';
import {
  loadSavedWheels,
  persistSavedWheels,
  PRESET_DECKS,
} from './utils/presets.js';
import {
  clampWeight,
  computeSessionStats,
  computeSliceLayout,
  formatDiscordResult,
  formatProbability,
  GAME_MODES,
  MAX_WEIGHT,
  MIN_WEIGHT,
  normalizeOptions,
} from './utils/wheel-math.js';
import { downloadWinnerCard } from './utils/share-card.js';

const state = loadState();
let savedWheels = loadSavedWheels();
let activeTab = 'list';
let lastWinner = null;
let activeSpinStartedAt = null;
let finishedSpinStartedAt = null;
let lastFailedAttempts = 0;

// Inside Discord the wheel must be shared across all participants
const inDiscordFrame = new URLSearchParams(window.location.search).has('frame_id');
let requireSync = inDiscordFrame;
let hasServerState = false;
let isHost = true;

const localSnapshot = {
  options: state.options.map((o) => ({ ...o })),
  history: [...state.history],
  eliminationMode: state.eliminationMode,
  hostOnlyOptions: Boolean(state.hostOnlyOptions),
  gameMode: state.gameMode,
  themeId: state.themeId,
};

if (inDiscordFrame) {
  state.options = [];
  state.history = [];
}

// DOM Elements
const roomStatusEl = document.getElementById('room-status');
const roomStatusTextEl = document.getElementById('room-status-text');
const discordStatusTextEl = document.getElementById('discord-status-text');
const muteBtn = document.getElementById('mute-btn');
const iconSoundOn = document.getElementById('icon-sound-on');
const iconSoundOff = document.getElementById('icon-sound-off');

const wheelStage = document.getElementById('wheel-stage');
const arcade3dMount = document.getElementById('arcade-3d-mount');
const arcadeCamBar = document.getElementById('arcade-cam-bar');
const camButtons = Array.from(document.querySelectorAll('.cam-btn'));
const stageFxCanvas = document.getElementById('stage-fx-canvas');
const wheelStageBox = document.getElementById('wheel-stage-box');
const wheelCanvas = document.getElementById('wheel-canvas');
const chargeMeterEl = document.getElementById('charge-meter');
const chargeTierLabelEl = document.getElementById('charge-tier-label');
const chargePercentEl = document.getElementById('charge-percent');
const chargeBarFillEl = document.getElementById('charge-bar-fill');
const spinBtn = document.getElementById('spin-btn');
const spinBtnLabel = document.getElementById('spin-btn-label');
const wheelHint = document.getElementById('wheel-hint');
const pipWinnerBox = document.getElementById('pip-last-winner');
const pipWinnerDot = document.getElementById('pip-winner-dot');
const pipWinnerText = document.getElementById('pip-winner-text');

const pointerReadoutSwatch = document.getElementById('pointer-readout-swatch');
const pointerReadoutLabel = document.getElementById('pointer-readout-label');
const pointerReadoutMeta = document.getElementById('pointer-readout-meta');
const royaleBanner = document.getElementById('royale-banner');
const royaleStatusText = document.getElementById('royale-status-text');
const modeButtons = Array.from(document.querySelectorAll('.mode-btn'));

const tabListBtn = document.getElementById('tab-list');
const tabHistoryBtn = document.getElementById('tab-history');
const listView = document.getElementById('list-view');
const historyView = document.getElementById('history-view');
const optionsCountBadge = document.getElementById('options-count');
const historyCountBadge = document.getElementById('history-count');

const hostAccessBar = document.getElementById('host-access-bar');
const hostLockBtn = document.getElementById('host-lock-btn');
const iconLockOpen = document.getElementById('icon-lock-open');
const iconLockClosed = document.getElementById('icon-lock-closed');
const hostLockLabel = document.getElementById('host-lock-label');
const hostLockAction = document.getElementById('host-lock-action');
const guestLockNotice = document.getElementById('guest-lock-notice');
const optionsListHeaderLabel = document.querySelector('.options-list-header span:first-child');

const addOptionForm = document.getElementById('add-option-form');
const optionInput = document.getElementById('option-input');
const addOptionBtn = document.getElementById('add-option-btn');
const shuffleBtn = document.getElementById('shuffle-btn');
const quickSaveBtn = document.getElementById('quick-save-btn');
const clearBtn = document.getElementById('clear-btn');
const optionsListEl = document.getElementById('options-list');
const emptyOptionsEl = document.getElementById('empty-options');
const restoreDefaultsBtn = document.getElementById('restore-defaults-btn');
const emptyOpenPresetsBtn = document.getElementById('empty-open-presets-btn');

const eliminationToggle = document.getElementById('elimination-toggle');
const eliminationSubtitle = document.getElementById('elimination-subtitle');
const historyTotalLabel = document.getElementById('history-total-label');
const clearHistoryBtn = document.getElementById('clear-history-btn');
const leaderboardSection = document.getElementById('leaderboard-section');
const leaderboardListEl = document.getElementById('leaderboard-list');
const historyListEl = document.getElementById('history-list');

const confettiCanvas = document.getElementById('confetti-canvas');
const winnerModal = document.getElementById('winner-modal');
const winnerAccentBar = document.getElementById('winner-accent-bar');
const winnerCrestImg = document.getElementById('winner-crest-img');
const winnerCrestFallback = document.getElementById('winner-crest-fallback');
const winnerModalHeading = document.getElementById('winner-modal-heading');
const winnerNameEl = document.getElementById('winner-name');
const winnerMetaEl = document.getElementById('winner-meta');
const winnerSubnoteEl = document.getElementById('winner-subnote');
const copyDiscordBtn = document.getElementById('copy-discord-btn');
const copyDiscordLabel = document.getElementById('copy-discord-label');
const downloadCardBtn = document.getElementById('download-card-btn');
const spinAgainBtn = document.getElementById('spin-again-btn');
const removeWinnerBtn = document.getElementById('remove-winner-btn');
const closeModalBtn = document.getElementById('close-modal-btn');
const closeModalX = document.getElementById('close-modal-x');

const openPresetsBtn = document.getElementById('open-presets-btn');
const presetsModal = document.getElementById('presets-modal');
const closePresetsBtn = document.getElementById('close-presets-btn');
const presetsGrid = document.getElementById('presets-grid');
const saveWheelForm = document.getElementById('save-wheel-form');
const saveWheelInput = document.getElementById('save-wheel-input');
const saveWheelFeedback = document.getElementById('save-wheel-feedback');
const savedWheelsBlock = document.getElementById('saved-wheels-block');
const savedWheelsGrid = document.getElementById('saved-wheels-grid');

const openThemesBtn = document.getElementById('open-themes-btn');
const themesModal = document.getElementById('themes-modal');
const closeThemesBtn = document.getElementById('close-themes-btn');
const themesGrid = document.getElementById('themes-grid');

// Bind victory crest asset with clean fallback
winnerCrestImg.addEventListener('error', () => {
  winnerCrestImg.classList.add('hidden');
  winnerCrestFallback.classList.remove('hidden');
});
winnerCrestImg.src = victoryCrestUrl;

// Engines
const sound = new SoundEngine(state.muted);
const confetti = new ConfettiCannon(confettiCanvas);
const stageFx = new StageFxEngine(stageFxCanvas);

// 3D Tilt & Anime Hold-to-Charge State
const tiltState = {
  targetX: 0,
  targetY: 0,
  currentX: 0,
  currentY: 0,
  spinBurst: 0,
  rafId: null,
};

const chargeState = {
  active: false,
  startedAt: 0,
  level: 0,
  lastTier: 0,
  lastOnomAt: 0,
  source: null,
  rafId: null,
  suppressNextClick: false,
};

let lastSuspenseOnomAt = 0;
let lastLocalLaunchAt = 0;
let shakeTimeoutId = null;

function triggerStageShake() {
  wheelStage.classList.remove('is-impact-shake');
  // Force reflow so rapid consecutive impacts re-trigger cleanly
  void wheelStage.offsetWidth;
  wheelStage.classList.add('is-impact-shake');
  if (shakeTimeoutId) clearTimeout(shakeTimeoutId);
  shakeTimeoutId = setTimeout(() => {
    wheelStage.classList.remove('is-impact-shake');
  }, 300);
}

function schedule3DUpdate() {
  if (tiltState.rafId !== null) return;
  const step = () => {
    tiltState.currentX += (tiltState.targetX - tiltState.currentX) * 0.14;
    tiltState.currentY += (tiltState.targetY - tiltState.currentY) * 0.14;
    tiltState.spinBurst *= 0.86;
    if (tiltState.spinBurst < 0.01) tiltState.spinBurst = 0;

    const tilt = compute3DTilt(
      tiltState.currentX,
      tiltState.currentY,
      chargeState.active ? chargeState.level : 0,
      tiltState.spinBurst
    );

    wheelStage.style.setProperty('--tilt-x', `${tilt.rotateX}deg`);
    wheelStage.style.setProperty('--tilt-y', `${tilt.rotateY}deg`);
    wheelStage.style.setProperty('--charge-scale', `${tilt.scale}`);
    wheelStage.style.setProperty('--bg-shift-x', `${tilt.bgShiftX}px`);
    wheelStage.style.setProperty('--bg-shift-y', `${tilt.bgShiftY}px`);
    wheel.set3DState(tilt);
    if (arcade3D?.active) {
      arcade3D.setPointerParallax(tiltState.currentX, tiltState.currentY, tiltState.spinBurst);
    }

    const settled =
      !chargeState.active &&
      tiltState.spinBurst === 0 &&
      Math.abs(tiltState.targetX - tiltState.currentX) < 0.004 &&
      Math.abs(tiltState.targetY - tiltState.currentY) < 0.004;

    if (settled) {
      tiltState.rafId = null;
    } else {
      tiltState.rafId = requestAnimationFrame(step);
    }
  };
  tiltState.rafId = requestAnimationFrame(step);
}

function syncStageFxAnchor() {
  const stageRect = wheelStage.getBoundingClientRect();
  if (stageRect.width > 0 && stageRect.height > 0) {
    stageFx.resize(stageRect.width, stageRect.height);
  }
  if (arcade3D?.active && stageRect.width > 0 && stageRect.height > 0) {
    const r = Math.min(stageRect.width, stageRect.height) * 0.29;
    stageFx.setWheelAnchor(stageRect.width * 0.5, stageRect.height * 0.47, r);
    return;
  }
  const canvasRect = wheelCanvas.getBoundingClientRect();
  if (canvasRect.width > 0 && canvasRect.height > 0) {
    const geom = wheel.getGeometry();
    const cx = canvasRect.left - stageRect.left + geom.cx;
    const cy = canvasRect.top - stageRect.top + geom.cy;
    stageFx.setWheelAnchor(cx, cy, geom.outerRimR);
  }
}

let arcade3D = null;

function setWheelOptions(options) {
  wheel.setOptions(options);
  if (arcade3D?.isAvailable()) {
    arcade3D.setOptions(options);
  }
}

const wheel = new RouletteWheel(wheelCanvas, {
  onTick: (speedRatio) => {
    sound.playTick(speedRatio);
    if (arcade3D?.active && speedRatio > 0.18) {
      arcade3D.spawnTickSparks(3, 0.7 + speedRatio * 0.75);
    }
  },
  onHeartbeat: (intensity) => {
    sound.playHeartbeat(intensity);
    wheelStage.classList.add('is-dramatic-tension');
  },
  onPointerSliceChange: updatePointerReadout,
  onSpinProgress: (t, speedRatio) => {
    stageFx.setSpinSpeed(speedRatio);
    if (t > 0.66 && t < 0.94) {
      const now = performance.now();
      if (now - lastSuspenseOnomAt > 720) {
        lastSuspenseOnomAt = now;
        stageFx.spawnOnomatopoeia('suspense');
      }
    }
  },
  onRenderFrame: (snapshot) => {
    if (arcade3D?.active) {
      arcade3D.syncWheelSnapshot(snapshot);
    }
  },
  onComplete: (winner) => {
    if (arcade3D?.active) {
      arcade3D.spawnTickSparks(16, 1.45);
    }
    handleSpinComplete(winner);
  },
  onCenterClick: () => startSpin(0.55),
  onHubPointerDown: () => beginCharge('hub'),
  onHubPointerUp: () => releaseCharge('hub'),
});

arcade3D = new ArcadeWheel3D(arcade3dMount, {
  onHubPointerDown: () => beginCharge('hub'),
  onHubPointerUp: () => releaseCharge('hub'),
  onDragSpin: () => startSpin(0.55),
  onManualAngleDelta: (diff) => wheel.nudgeAngle(diff),
  onContextLost: () => {
    wheelStage.classList.remove('is-arcade-3d');
    arcadeCamBar.classList.add('hidden');
    stageFx.setSuppressAmbient(false);
    wheel.setExternal3DMode(false);
  },
});

const syncClient = new RoomSyncClient({
  getHello: () => ({
    type: 'HELLO',
    options: hasServerState ? state.options : localSnapshot.options,
    removeWinner: hasServerState ? state.eliminationMode : localSnapshot.eliminationMode,
    hostOnlyOptions: hasServerState
      ? Boolean(state.hostOnlyOptions)
      : Boolean(localSnapshot.hostOnlyOptions),
    gameMode: hasServerState ? state.gameMode : localSnapshot.gameMode,
    themeId: hasServerState ? state.themeId : localSnapshot.themeId,
  }),
  onState: applyServerState,
  onSpinStart: applyServerSpinStart,
  onParticipants: (participants) => {
    updateRoomStatus({
      status: syncClient.status,
      participants,
      roomId: syncClient.roomId,
    });
  },
  onConnectionChange: updateRoomStatus,
});

function sendShared(payload) {
  if (syncClient.send(payload)) return true;
  return requireSync;
}

function isOfflineInDiscord() {
  return requireSync && !syncClient.isConnected();
}

function isOptionsLockedForMe() {
  return Boolean(state.hostOnlyOptions && !isHost);
}

function formatTimeNow(timestamp = Date.now()) {
  try {
    return new Date(timestamp).toLocaleTimeString('es-ES', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function applyThemeVisuals(themeId) {
  const theme = getTheme(themeId);
  state.themeId = theme.id;
  document.documentElement.setAttribute('data-theme', theme.id);
  document.documentElement.style.setProperty(
    '--sanctuary-bg-url',
    `url("${getThemeBackdropUrl(theme.id)}")`
  );
  sound.setSoundProfile(theme.soundProfile);
  wheel.setTheme(theme.id);
  stageFx.setTheme(theme.id);
  confetti.setTheme(theme.id);

  const useArcade3D = theme.id === 'cyber' && Boolean(arcade3D?.isAvailable());
  wheelStage.classList.toggle('is-arcade-3d', useArcade3D);
  arcadeCamBar.classList.toggle('hidden', !useArcade3D);
  stageFx.setSuppressAmbient(useArcade3D);
  if (arcade3D?.isAvailable()) {
    arcade3D.setActive(useArcade3D);
    if (useArcade3D) {
      arcade3D.setOptions(state.options);
    }
  }
  wheel.setExternal3DMode(useArcade3D);
  syncStageFxAnchor();
  renderThemesGrid();
}

function updatePointerReadout(sliceInfo) {
  if (!sliceInfo) {
    pointerReadoutSwatch.style.backgroundColor = 'var(--accent-mid)';
    pointerReadoutLabel.textContent =
      state.options.length === 0 ? 'Agrega opciones para comenzar' : 'Listo para girar';
    pointerReadoutMeta.textContent = '';
    return;
  }
  pointerReadoutSwatch.style.backgroundColor = sliceInfo.color;
  pointerReadoutLabel.textContent = sliceInfo.label;
  pointerReadoutMeta.textContent = formatProbability(sliceInfo.probability);
}

function syncSoundUI() {
  const muted = sound.isMuted();
  muteBtn.classList.toggle('is-muted', muted);
  muteBtn.setAttribute('aria-pressed', String(muted));
  muteBtn.setAttribute('aria-label', muted ? 'Activar audio' : 'Silenciar audio');
  muteBtn.title = muted ? 'Activar efectos de sonido' : 'Silenciar efectos de sonido';
  iconSoundOn.classList.toggle('hidden', muted);
  iconSoundOff.classList.toggle('hidden', !muted);
}

function updateDiscordStatus({ label, detail }) {
  discordStatusTextEl.textContent = label;
  discordStatusTextEl.title = detail || label;
}

function updateRoomStatus({ status, participants, roomId, failedAttempts = 0 }) {
  lastFailedAttempts = failedAttempts;
  if (status === 'connected') {
    const count = Math.max(1, Number(participants) || 1);
    roomStatusEl.className = 'live-status status-live';
    roomStatusTextEl.textContent = `En vivo · ${count} en sala`;
    roomStatusEl.title = `Sincronizado en sala "${roomId}" (${count} conectados)`;
  } else if (status === 'connecting') {
    roomStatusEl.className = 'live-status status-connecting';
    roomStatusTextEl.textContent = 'Conectando...';
    roomStatusEl.title = `Conectando a sala "${roomId}"`;
  } else {
    roomStatusEl.className = 'live-status status-disconnected';
    roomStatusTextEl.textContent = 'Modo sin red';
    roomStatusEl.title = 'Sin conexión con /api/room (reintentando)';
  }
  syncControlsState();
}

function applyServerState(serverState, elapsedMs = 0) {
  if (!serverState) return;
  hasServerState = true;

  state.options = Array.isArray(serverState.options)
    ? normalizeOptions(serverState.options)
    : DEFAULT_OPTIONS.map((o) => ({ ...o }));
  state.history = Array.isArray(serverState.history) ? serverState.history.slice(0, 15) : [];
  state.eliminationMode = Boolean(serverState.removeWinner);
  state.hostOnlyOptions = Boolean(serverState.hostOnlyOptions);
  if (typeof serverState.isHost === 'boolean') {
    isHost = serverState.isHost;
  }
  state.gameMode = serverState.gameMode || 'classic';
  state.royaleRound = Number(serverState.royaleRound) || 0;

  if (serverState.themeId && serverState.themeId !== state.themeId) {
    applyThemeVisuals(serverState.themeId);
  }

  eliminationToggle.checked = state.eliminationMode;

  if (typeof serverState.participants === 'number') {
    updateRoomStatus({
      status: syncClient.status,
      participants: serverState.participants,
      roomId: syncClient.roomId,
    });
  }

  setWheelOptions(state.options);

  if (serverState.spin) {
    const spin = serverState.spin;
    if (
      activeSpinStartedAt !== spin.startedAt &&
      finishedSpinStartedAt !== spin.startedAt
    ) {
      activeSpinStartedAt = spin.startedAt;
      closeWinnerModal();
      wheel.startSyncedSpin({
        startRotation: spin.startRotation,
        targetRotation: spin.targetRotation,
        duration: spin.duration,
        dramatic: Boolean(spin.dramatic),
        elapsedMs,
        winner: spin.winner,
      });
    }
  } else {
    activeSpinStartedAt = null;
    wheelStage.classList.remove('is-dramatic-tension');
    if (!wheel.isSpinning && typeof serverState.rotation === 'number') {
      wheel.setAngle(serverState.rotation);
    }
    if (lastWinner && !winnerModal.classList.contains('hidden')) {
      const stillExists = state.options.some((o) => o.label === lastWinner.label);
      if (!stillExists && !lastWinner.removed && !lastWinner.isChampion) {
        lastWinner.removed = true;
        openWinnerModal(lastWinner);
      } else {
        spinAgainBtn.disabled = state.options.length < 2;
      }
    }
  }

  const isEditingInline =
    !isOptionsLockedForMe() &&
    document.activeElement?.classList?.contains('option-inline-input') &&
    optionsListEl.children.length === state.options.length;
  updateApp({ skipOptionsRender: isEditingInline });
}

function applyServerSpinStart(serverState, elapsedMs = 0) {
  if (!serverState || !serverState.spin) return;
  hasServerState = true;

  state.options = Array.isArray(serverState.options)
    ? normalizeOptions(serverState.options)
    : state.options;
  state.eliminationMode = Boolean(serverState.removeWinner);
  state.hostOnlyOptions = Boolean(serverState.hostOnlyOptions);
  if (typeof serverState.isHost === 'boolean') {
    isHost = serverState.isHost;
  }
  state.gameMode = serverState.gameMode || state.gameMode;
  state.royaleRound = Number(serverState.royaleRound) || 0;
  eliminationToggle.checked = state.eliminationMode;
  setWheelOptions(state.options);

  const spin = serverState.spin;
  if (activeSpinStartedAt !== spin.startedAt) {
    activeSpinStartedAt = spin.startedAt;
    finishedSpinStartedAt = null;
    closeWinnerModal();
    arcade3D?.clearWinnerHologram();
    sound.unlock();
    sound.playSpinLaunch(Boolean(spin.dramatic));
    if (performance.now() - lastLocalLaunchAt > 600) {
      sound.playAnimeImpact(0.85);
      tiltState.spinBurst = 0.72;
      schedule3DUpdate();
      stageFx.triggerImpact('launch', 0.85);
      triggerStageShake();
    }
    wheel.startSyncedSpin({
      startRotation: spin.startRotation,
      targetRotation: spin.targetRotation,
      duration: spin.duration,
      dramatic: Boolean(spin.dramatic),
      elapsedMs,
      winner: spin.winner,
    });
  }

  updateApp();
}

function renderOptionsList() {
  const layout = computeSliceLayout(state.options);
  const total = layout.length;
  optionsCountBadge.textContent = String(total);
  optionsListEl.innerHTML = '';

  if (total === 0) {
    emptyOptionsEl.classList.remove('hidden');
    optionsListEl.classList.add('hidden');
  } else {
    emptyOptionsEl.classList.add('hidden');
    optionsListEl.classList.remove('hidden');

    const editLocked = wheel.isSpinning || isOptionsLockedForMe();
    const fragment = document.createDocumentFragment();
    layout.forEach((slice) => {
      const palette = getThemeSlicePalette(state.themeId, slice.index, total);

      const li = document.createElement('li');
      li.className = 'option-item';

      const swatch = document.createElement('span');
      swatch.className = 'option-swatch';
      swatch.style.backgroundColor = palette.bg;
      swatch.setAttribute('aria-hidden', 'true');

      const labelInput = document.createElement('input');
      labelInput.type = 'text';
      labelInput.className = 'option-inline-input';
      labelInput.value = slice.label;
      labelInput.maxLength = 80;
      labelInput.autocomplete = 'off';
      labelInput.spellcheck = false;
      labelInput.dataset.index = String(slice.index);
      labelInput.dataset.original = slice.label;
      labelInput.disabled = editLocked;
      labelInput.setAttribute('aria-label', `Editar opción ${slice.index + 1}: ${slice.label}`);
      labelInput.title = isOptionsLockedForMe()
        ? 'Solo el anfitrión puede editar opciones'
        : 'Clic para editar esta opción';

      const probSpan = document.createElement('span');
      probSpan.className = 'option-prob tabular-nums';
      probSpan.textContent = formatProbability(slice.probability);

      const stepper = document.createElement('div');
      stepper.className = 'weight-stepper';

      const decBtn = document.createElement('button');
      decBtn.type = 'button';
      decBtn.className = 'weight-btn weight-dec-btn';
      decBtn.dataset.index = String(slice.index);
      decBtn.disabled = editLocked || slice.weight <= MIN_WEIGHT;
      decBtn.setAttribute('aria-label', `Reducir peso de ${slice.label}`);
      decBtn.textContent = '−';

      const weightVal = document.createElement('span');
      weightVal.className = 'weight-val tabular-nums';
      weightVal.textContent = `${slice.weight}×`;

      const incBtn = document.createElement('button');
      incBtn.type = 'button';
      incBtn.className = 'weight-btn weight-inc-btn';
      incBtn.dataset.index = String(slice.index);
      incBtn.disabled = editLocked || slice.weight >= MAX_WEIGHT;
      incBtn.setAttribute('aria-label', `Aumentar peso de ${slice.label}`);
      incBtn.textContent = '+';

      stepper.append(decBtn, weightVal, incBtn);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'option-delete-btn';
      delBtn.dataset.index = String(slice.index);
      delBtn.disabled = editLocked;
      delBtn.setAttribute('aria-label', `Eliminar ${slice.label}`);
      delBtn.title = `Eliminar ${slice.label}`;
      delBtn.innerHTML =
        '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';

      li.append(swatch, labelInput, probSpan, stepper, delBtn);
      fragment.appendChild(li);
    });

    optionsListEl.appendChild(fragment);
  }
}

function renderHistory() {
  const count = state.history.length;
  historyCountBadge.textContent = String(count);
  historyTotalLabel.textContent =
    count === 1 ? '1 giro en la sesión' : `${count} giros en la sesión`;
  historyListEl.innerHTML = '';

  if (count === 0) {
    clearHistoryBtn.classList.add('hidden');
    leaderboardSection.classList.add('hidden');
    const emptyLi = document.createElement('li');
    emptyLi.className = 'history-empty';
    emptyLi.textContent = 'Aún no hay resultados registrados en esta sesión.';
    historyListEl.appendChild(emptyLi);
    pipWinnerBox.classList.add('hidden');
    return;
  }

  clearHistoryBtn.classList.remove('hidden');

  const latest = state.history[0];
  pipWinnerDot.style.backgroundColor = latest.color;
  pipWinnerText.textContent = latest.label;
  pipWinnerBox.classList.remove('hidden');

  // Session Leaderboard
  const stats = computeSessionStats(state.history);
  if (stats.leaderboard.length > 0) {
    leaderboardSection.classList.remove('hidden');
    leaderboardListEl.innerHTML = '';
    const maxWins = stats.leaderboard[0].wins;
    const lbFrag = document.createDocumentFragment();

    stats.leaderboard.forEach((entry) => {
      const li = document.createElement('li');
      li.className = 'leaderboard-item';

      const row = document.createElement('div');
      row.className = 'leaderboard-row';

      const name = document.createElement('span');
      name.className = 'leaderboard-name';
      name.textContent = entry.label;

      const wins = document.createElement('span');
      wins.className = 'leaderboard-count tabular-nums';
      wins.textContent = entry.wins === 1 ? '1 vez' : `${entry.wins} veces`;

      row.append(name, wins);

      const track = document.createElement('div');
      track.className = 'leaderboard-bar-track';

      const fill = document.createElement('div');
      fill.className = 'leaderboard-bar-fill';
      fill.style.width = `${Math.max(12, Math.round((entry.wins / maxWins) * 100))}%`;
      fill.style.backgroundColor = entry.color;

      track.appendChild(fill);
      li.append(row, track);
      lbFrag.appendChild(li);
    });
    leaderboardListEl.appendChild(lbFrag);
  }

  const fragment = document.createDocumentFragment();
  state.history.slice(0, 15).forEach((item) => {
    const li = document.createElement('li');
    li.className = 'history-item';

    const dot = document.createElement('span');
    dot.className = 'history-dot';
    dot.style.backgroundColor = item.color;
    dot.setAttribute('aria-hidden', 'true');

    const labelSpan = document.createElement('span');
    labelSpan.className = 'history-label';
    labelSpan.textContent = item.isChampion ? `Campeón: ${item.label}` : item.label;
    labelSpan.title = item.label;

    const timeSpan = document.createElement('span');
    timeSpan.className = 'history-time tabular-nums';
    timeSpan.textContent =
      typeof item.at === 'number' ? formatTimeNow(item.at) : item.time || '';

    li.append(dot, labelSpan, timeSpan);
    fragment.appendChild(li);
  });

  historyListEl.appendChild(fragment);
}

function syncControlsState() {
  const spinning = wheel.isSpinning;
  const offline = isOfflineInDiscord();
  const locked = spinning || offline;
  const count = state.options.length;
  const canSpin = !locked && count >= 2;

  spinBtn.disabled = !canSpin;
  if (spinning) {
    spinBtnLabel.textContent = state.gameMode === 'dramatic' ? 'En suspenso...' : 'Girando...';
  } else if (state.gameMode === 'royale') {
    spinBtnLabel.textContent = 'Girar Ronda';
  } else if (state.gameMode === 'dramatic') {
    spinBtnLabel.textContent = 'Giro Dramático';
  } else {
    spinBtnLabel.textContent = 'Girar Ruleta';
  }

  wheelStageBox.classList.toggle('is-waiting', requireSync && !hasServerState);

  // Mode buttons
  modeButtons.forEach((btn) => {
    const isActive = btn.dataset.mode === state.gameMode;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-checked', String(isActive));
    btn.disabled = locked;
  });

  // Royale progress indicator
  if (state.gameMode === 'royale') {
    royaleBanner.classList.remove('hidden');
    if (count === 1) {
      royaleStatusText.textContent = `Torneo finalizado · Campeón: ${state.options[0].label}`;
    } else {
      const nextRound = (state.royaleRound || 0) + 1;
      royaleStatusText.textContent = `Último en pie · Ronda ${nextRound} · Quedan ${count}`;
    }
    eliminationToggle.checked = true;
    eliminationToggle.disabled = true;
    eliminationSubtitle.textContent = 'Activo automáticamente en modo Último en pie';
  } else {
    royaleBanner.classList.add('hidden');
    eliminationToggle.checked = state.eliminationMode;
    eliminationToggle.disabled = locked;
    eliminationSubtitle.textContent = 'Ideal para sorteos sin repetir ganadores';
  }

  if (offline && !spinning) {
    wheelHint.textContent =
      lastFailedAttempts >= 3
        ? 'No se puede conectar con la sala compartida. Reintentando...'
        : 'Conectando con la sala compartida...';
    wheelHint.classList.remove('hidden');
  } else if (requireSync && !hasServerState) {
    wheelHint.textContent = 'Cargando la ruleta de la sala...';
    wheelHint.classList.remove('hidden');
  } else if (state.gameMode === 'royale' && count === 1) {
    wheelHint.textContent = '¡Ya hay un Gran Campeón! Carga una plantilla o agrega opciones para reiniciar.';
    wheelHint.classList.remove('hidden');
  } else {
    wheelHint.textContent = 'Agrega al menos 2 opciones para poder girar';
    wheelHint.classList.toggle('hidden', count >= 2 || spinning);
  }

  // Host option-editing permission control bar
  const optionsLockedByHost = isOptionsLockedForMe();
  const editLocked = locked || optionsLockedByHost;

  if (isHost) {
    hostAccessBar.classList.remove('hidden');
    hostLockBtn.classList.remove('hidden');
    guestLockNotice.classList.add('hidden');
    hostLockBtn.disabled = offline;
    const isRestricted = Boolean(state.hostOnlyOptions);
    hostLockBtn.classList.toggle('is-locked', isRestricted);
    hostLockBtn.setAttribute('aria-pressed', String(isRestricted));
    iconLockOpen.classList.toggle('hidden', isRestricted);
    iconLockClosed.classList.toggle('hidden', !isRestricted);
    hostLockLabel.textContent = isRestricted
      ? 'Solo tú pones opciones'
      : 'Todos ponen opciones';
    hostLockAction.textContent = isRestricted ? 'Permitir a todos' : 'Solo yo';
  } else if (state.hostOnlyOptions) {
    hostAccessBar.classList.remove('hidden');
    hostLockBtn.classList.add('hidden');
    guestLockNotice.classList.remove('hidden');
  } else {
    hostAccessBar.classList.add('hidden');
  }

  if (optionsListHeaderLabel) {
    optionsListHeaderLabel.textContent = optionsLockedByHost
      ? 'Opción · solo lectura'
      : 'Opción · clic para editar';
  }

  optionInput.disabled = editLocked;
  optionInput.placeholder = optionsLockedByHost
    ? 'Solo el anfitrión puede agregar opciones'
    : 'Agregar opción y presionar Enter...';
  addOptionBtn.disabled = editLocked;
  shuffleBtn.disabled = editLocked || count < 2;
  quickSaveBtn.disabled = locked || count === 0;
  clearBtn.disabled = editLocked || count === 0;
  restoreDefaultsBtn.disabled = editLocked;

  optionsListEl.querySelectorAll('.option-inline-input').forEach((input) => {
    input.disabled = editLocked;
  });
  optionsListEl.querySelectorAll('.option-delete-btn').forEach((btn) => {
    btn.disabled = editLocked;
  });
  optionsListEl.querySelectorAll('.weight-btn').forEach((btn) => {
    const idx = Number(btn.dataset.index);
    const w = state.options[idx]?.weight ?? 1;
    if (btn.classList.contains('weight-dec-btn')) {
      btn.disabled = editLocked || w <= MIN_WEIGHT;
    } else {
      btn.disabled = editLocked || w >= MAX_WEIGHT;
    }
  });
}

function updateApp({ skipOptionsRender = false } = {}) {
  setWheelOptions(state.options);
  if (!skipOptionsRender) {
    renderOptionsList();
  }
  renderHistory();
  syncControlsState();

  if (!requireSync || hasServerState) {
    saveState(state);
  }
}

function switchTab(tab) {
  activeTab = tab === 'history' ? 'history' : 'list';
  const isList = activeTab === 'list';
  const isHistory = activeTab === 'history';

  tabListBtn.classList.toggle('active', isList);
  tabHistoryBtn.classList.toggle('active', isHistory);
  tabListBtn.setAttribute('aria-selected', String(isList));
  tabHistoryBtn.setAttribute('aria-selected', String(isHistory));

  listView.classList.toggle('hidden', !isList);
  historyView.classList.toggle('hidden', !isHistory);
}

function updateChargeUI(level, isCharging) {
  if (!isCharging || level < 0.04) {
    chargeMeterEl.classList.add('hidden');
    chargeMeterEl.dataset.tier = '0';
    wheelStage.classList.remove('is-charging', 'is-overdrive');
    return;
  }

  const tierInfo = getChargeTier(level);
  const pct = Math.round(level * 100);
  chargeMeterEl.classList.remove('hidden');
  chargeMeterEl.dataset.tier = String(tierInfo.tier);
  chargeTierLabelEl.textContent = tierInfo.label;
  chargePercentEl.textContent = `${pct}%`;
  chargeBarFillEl.style.width = `${pct}%`;
  wheelStage.classList.add('is-charging');
  wheelStage.classList.toggle('is-overdrive', tierInfo.tier >= 3);
  spinBtnLabel.textContent = tierInfo.tier >= 3 ? '¡SUELTA OVERDRIVE!' : '¡Suelta para girar!';
}

function beginCharge(source) {
  if (chargeState.active || wheel.isSpinning || state.options.length < 2 || isOfflineInDiscord()) {
    return;
  }
  closeWinnerModal();
  sound.unlock();

  chargeState.active = true;
  chargeState.source = source;
  chargeState.startedAt = performance.now();
  chargeState.level = 0;
  chargeState.lastTier = 0;
  chargeState.lastOnomAt = 0;

  const tickCharge = (now) => {
    if (!chargeState.active) return;
    const heldMs = now - chargeState.startedAt;
    const level = computeChargeLevel(heldMs, 1450);
    chargeState.level = level;

    if (heldMs > 95) {
      sound.startChargeSound();
      sound.updateChargeSound(level);
      stageFx.setChargeState(level, true);
      wheel.setChargeState(level, true);
      updateChargeUI(level, true);
      schedule3DUpdate();

      const tierInfo = getChargeTier(level);
      const onomInterval = tierInfo.tier >= 3 ? 340 : 420;
      if (tierInfo.tier > chargeState.lastTier || now - chargeState.lastOnomAt > onomInterval) {
        chargeState.lastTier = tierInfo.tier;
        chargeState.lastOnomAt = now;
        stageFx.spawnOnomatopoeia(tierInfo.tier >= 3 ? 'overdrive' : 'charge');
      }
    }

    chargeState.rafId = requestAnimationFrame(tickCharge);
  };

  chargeState.rafId = requestAnimationFrame(tickCharge);
}

function cancelCharge() {
  if (!chargeState.active) return;
  chargeState.active = false;
  chargeState.source = null;
  chargeState.level = 0;
  if (chargeState.rafId) {
    cancelAnimationFrame(chargeState.rafId);
    chargeState.rafId = null;
  }
  sound.stopChargeSound();
  stageFx.setChargeState(0, false);
  wheel.setChargeState(0, false);
  updateChargeUI(0, false);
  syncControlsState();
  schedule3DUpdate();
}

function releaseCharge(source) {
  if (!chargeState.active) return;
  if (source && chargeState.source && chargeState.source !== source) return;

  const peakCharge = chargeState.level;
  const fromButton = chargeState.source === 'button';

  chargeState.active = false;
  chargeState.source = null;
  chargeState.level = 0;
  if (chargeState.rafId) {
    cancelAnimationFrame(chargeState.rafId);
    chargeState.rafId = null;
  }

  sound.stopChargeSound();
  stageFx.setChargeState(0, false);
  wheel.setChargeState(0, false);
  updateChargeUI(0, false);

  if (fromButton) {
    chargeState.suppressNextClick = true;
    setTimeout(() => {
      chargeState.suppressNextClick = false;
    }, 80);
  }

  startSpin(peakCharge);
}

function startSpin(chargePower = 0) {
  if (wheel.isSpinning || state.options.length < 2) return;
  closeWinnerModal();
  arcade3D?.clearWinnerHologram();
  sound.unlock();

  const safePower = Math.max(0, Math.min(1, Number(chargePower) || 0));
  const impactIntensity = 0.62 + safePower * 0.68;
  lastSuspenseOnomAt = 0;
  tiltState.spinBurst = 0.52 + safePower * 0.48;
  schedule3DUpdate();

  if (syncClient.isConnected()) {
    lastLocalLaunchAt = performance.now();
    stageFx.triggerImpact('launch', impactIntensity);
    sound.playAnimeImpact(impactIntensity);
    triggerStageShake();
    syncClient.send({ type: 'SPIN' });
    return;
  }

  if (requireSync) return;

  const dramatic = state.gameMode === 'dramatic' || safePower >= 0.86;
  sound.playSpinLaunch(dramatic);
  sound.playAnimeImpact(impactIntensity);
  stageFx.triggerImpact('launch', impactIntensity);
  triggerStageShake();

  const started = wheel.spin({ dramatic });
  if (started) {
    syncControlsState();
  }
}

function handleSpinComplete(winner) {
  wheelStage.classList.remove('is-dramatic-tension');
  stageFx.setSpinSpeed(0);
  if (!winner || winner.index < 0) {
    syncControlsState();
    return;
  }

  if (activeSpinStartedAt !== null) {
    finishedSpinStartedAt = activeSpinStartedAt;
    activeSpinStartedAt = null;
  }

  const isSynced = requireSync || syncClient.isConnected();
  const isRoyale = state.gameMode === 'royale';
  const shouldEliminate = isRoyale || state.eliminationMode;

  let modalPayload = {
    ...winner,
    removed: shouldEliminate,
    isChampion: false,
    eliminatedLabel: null,
  };

  if (!isSynced) {
    let removed = false;
    if (shouldEliminate && winner.index < state.options.length) {
      state.options.splice(winner.index, 1);
      removed = true;
    }

    if (isRoyale) {
      state.royaleRound = (state.royaleRound || 0) + 1;
      if (state.options.length === 1) {
        const survivor = state.options[0];
        const survivorPalette = getThemeSlicePalette(state.themeId, 0, 1);
        modalPayload = {
          index: 0,
          label: survivor.label,
          color: survivorPalette.bg,
          probability: 100,
          removed: false,
          isChampion: true,
          eliminatedLabel: winner.label,
        };
      }
    } else {
      modalPayload.removed = removed;
    }

    state.history.unshift({
      label: modalPayload.label,
      color: modalPayload.color,
      probability: modalPayload.probability,
      isChampion: modalPayload.isChampion,
      mode: state.gameMode,
      time: formatTimeNow(),
    });
    state.history = state.history.slice(0, 15);

    sound.playAnimeImpact(modalPayload.isChampion ? 1.2 : 0.95);
    sound.playVictory(modalPayload.isChampion);
    stageFx.triggerImpact('victory', modalPayload.isChampion ? 1.3 : 1.05);
    triggerStageShake();
    confetti.burst({ grand: modalPayload.isChampion });

    lastWinner = modalPayload;
    if (arcade3D?.active) {
      arcade3D.showWinnerHologram(modalPayload);
    }
    updateApp();
    const modalDelayMs = arcade3D?.active ? 3400 : 220;
    setTimeout(() => {
      if (lastWinner === modalPayload) openWinnerModal(lastWinner);
    }, modalDelayMs);
    return;
  }

  // In synced mode, infer Royale champion cleanly if 2 options existed before elimination
  if (isRoyale && state.options.length === 2) {
    const survivorIdx = winner.index === 0 ? 1 : 0;
    const survivor = state.options[survivorIdx];
    if (survivor) {
      const survivorPalette = getThemeSlicePalette(state.themeId, 0, 1);
      modalPayload = {
        index: 0,
        label: survivor.label,
        color: survivorPalette.bg,
        probability: 100,
        removed: false,
        isChampion: true,
        eliminatedLabel: winner.label,
      };
    }
  }

  sound.playAnimeImpact(modalPayload.isChampion ? 1.2 : 0.95);
  sound.playVictory(modalPayload.isChampion);
  stageFx.triggerImpact('victory', modalPayload.isChampion ? 1.3 : 1.05);
  triggerStageShake();
  confetti.burst({ grand: modalPayload.isChampion });

  lastWinner = modalPayload;
  if (arcade3D?.active) {
    arcade3D.showWinnerHologram(modalPayload);
  }
  syncControlsState();
  const modalDelayMs = arcade3D?.active ? 3400 : 220;
  setTimeout(() => {
    if (lastWinner === modalPayload) openWinnerModal(lastWinner);
  }, modalDelayMs);
}

function openWinnerModal(winner) {
  winnerAccentBar.style.backgroundColor = winner.color;
  winnerModal.style.setProperty('--winner-color', winner.color || 'var(--accent-mid)');
  winnerModal.classList.toggle('is-champion', Boolean(winner.isChampion));
  winnerNameEl.textContent = winner.label;
  // Restart the entrance animations every time the modal opens.
  winnerModal.classList.remove('is-revealing');
  void winnerModal.offsetWidth;
  winnerModal.classList.add('is-revealing');
  copyDiscordLabel.textContent = 'Copiar para Discord';

  if (winner.isChampion) {
    winnerModalHeading.textContent = '¡Gran Campeón Definitivo!';
    winnerMetaEl.textContent = winner.eliminatedLabel
      ? `Último eliminado: ${winner.eliminatedLabel} · Modo Último en pie`
      : 'Último sobreviviente en la arena';
    winnerSubnoteEl.textContent = 'Ha sobrevivido a todas las rondas del torneo';
    winnerSubnoteEl.classList.remove('hidden');
    removeWinnerBtn.classList.add('hidden');
  } else {
    winnerModalHeading.textContent =
      state.gameMode === 'royale'
        ? 'Eliminado de la Arena'
        : 'El destino ha dictado sentencia';
    const probText =
      typeof winner.probability === 'number'
        ? `Probabilidad: ${formatProbability(winner.probability)}`
        : '';
    const modeLabel = GAME_MODES[state.gameMode]?.label || 'Clásico';
    winnerMetaEl.textContent = probText ? `${probText} · Modo ${modeLabel}` : `Modo ${modeLabel}`;

    if (winner.removed) {
      winnerSubnoteEl.textContent =
        state.gameMode === 'royale'
          ? 'Fuera del torneo · Sigue girando hasta el campeón'
          : 'Eliminado automáticamente de la ruleta';
      winnerSubnoteEl.classList.remove('hidden');
      removeWinnerBtn.classList.add('hidden');
    } else {
      winnerSubnoteEl.classList.add('hidden');
      removeWinnerBtn.classList.toggle('hidden', isOptionsLockedForMe());
    }
  }

  const canSpinAgain = state.options.length >= 2 && !winner.isChampion;
  spinAgainBtn.disabled = !canSpinAgain;
  spinAgainBtn.textContent = state.gameMode === 'royale' ? 'Siguiente ronda' : 'Girar de nuevo';

  winnerModal.classList.remove('hidden');
  if (!spinAgainBtn.disabled) {
    spinAgainBtn.focus();
  } else {
    closeModalBtn.focus();
  }
}

function closeWinnerModal() {
  winnerModal.classList.add('hidden');
}

/* Presets & Saved Wheels Modal */
function renderPresetsModal() {
  presetsGrid.innerHTML = '';
  const lockedForMe = isOptionsLockedForMe();
  const frag = document.createDocumentFragment();
  PRESET_DECKS.forEach((deck) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preset-card';
    btn.dataset.presetId = deck.id;
    btn.disabled = lockedForMe;
    if (lockedForMe) {
      btn.title = 'Solo el anfitrión puede cambiar las opciones';
    }

    const meta = document.createElement('span');
    meta.className = 'preset-card-meta';
    const modeName = GAME_MODES[deck.mode]?.label || 'Clásico';
    meta.textContent = `${deck.category} · ${deck.options.length} opciones · ${modeName}`;

    const title = document.createElement('h4');
    title.className = 'preset-card-title';
    title.textContent = deck.name;

    const desc = document.createElement('p');
    desc.className = 'preset-card-desc';
    desc.textContent = deck.description;

    btn.append(meta, title, desc);
    frag.appendChild(btn);
  });
  presetsGrid.appendChild(frag);

  renderSavedWheels();
}

function renderSavedWheels() {
  if (savedWheels.length === 0) {
    savedWheelsBlock.classList.add('hidden');
    return;
  }
  savedWheelsBlock.classList.remove('hidden');
  savedWheelsGrid.innerHTML = '';

  const lockedForMe = isOptionsLockedForMe();
  const frag = document.createDocumentFragment();
  savedWheels.forEach((wheelItem) => {
    const row = document.createElement('div');
    row.className = 'saved-wheel-row';

    const info = document.createElement('div');
    info.className = 'saved-wheel-info';

    const name = document.createElement('span');
    name.className = 'saved-wheel-name';
    name.textContent = wheelItem.name;

    const meta = document.createElement('span');
    meta.className = 'saved-wheel-meta tabular-nums';
    meta.textContent = `${wheelItem.options.length} opciones · ${GAME_MODES[wheelItem.gameMode]?.label || 'Clásico'}`;

    info.append(name, meta);

    const actions = document.createElement('div');
    actions.className = 'saved-wheel-actions';

    const loadBtn = document.createElement('button');
    loadBtn.type = 'button';
    loadBtn.className = 'btn btn-secondary btn-sm saved-load-btn';
    loadBtn.dataset.savedId = wheelItem.id;
    loadBtn.disabled = lockedForMe;
    loadBtn.textContent = 'Cargar';

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-ghost btn-ghost-danger btn-sm saved-delete-btn';
    delBtn.dataset.savedId = wheelItem.id;
    delBtn.setAttribute('aria-label', `Eliminar ruleta guardada ${wheelItem.name}`);
    delBtn.textContent = 'Borrar';

    actions.append(loadBtn, delBtn);
    row.append(info, actions);
    frag.appendChild(row);
  });
  savedWheelsGrid.appendChild(frag);
}

function openPresetsModal(focusSave = false) {
  saveWheelFeedback.classList.add('hidden');
  renderPresetsModal();
  presetsModal.classList.remove('hidden');
  if (focusSave) {
    saveWheelInput.focus();
  }
}

function closePresetsModal() {
  presetsModal.classList.add('hidden');
}

function applyPresetData({ options, gameMode }) {
  if (wheel.isSpinning || isOptionsLockedForMe()) return;
  const clean = normalizeOptions(options);
  const nextMode = gameMode || 'classic';
  sound.playUiClick();

  if (sendShared({ type: 'LOAD_PRESET', options: clean, gameMode: nextMode })) {
    closePresetsModal();
    return;
  }

  state.options = clean;
  state.gameMode = nextMode;
  state.royaleRound = 0;
  updateApp();
  closePresetsModal();
}

/* Themes Modal */
function renderThemesGrid() {
  themesGrid.innerHTML = '';
  const frag = document.createDocumentFragment();
  THEME_LIST.forEach((theme) => {
    const isActive = theme.id === state.themeId;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `theme-card${isActive ? ' active' : ''}`;
    btn.dataset.themeId = theme.id;
    btn.setAttribute('aria-pressed', String(isActive));
    btn.setAttribute('aria-label', `Tema ${theme.name}: ${theme.subtitle}`);

    const banner = document.createElement('div');
    banner.className = 'theme-preview-banner';

    const img = document.createElement('img');
    img.className = 'theme-preview-img';
    img.src = getThemeBackdropUrl(theme.id);
    img.alt = `Vista previa de ${theme.name}`;
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('error', () => {
      img.classList.add('hidden');
    });

    const scrim = document.createElement('div');
    scrim.className = 'theme-preview-scrim';
    scrim.setAttribute('aria-hidden', 'true');

    const swatches = document.createElement('div');
    swatches.className = 'theme-swatches';
    theme.swatches.forEach((hex) => {
      const bar = document.createElement('span');
      bar.className = 'theme-swatch-bar';
      bar.style.backgroundColor = hex;
      swatches.appendChild(bar);
    });

    banner.append(img, scrim, swatches);

    const kicker = document.createElement('span');
    kicker.className = 'theme-card-kicker';
    kicker.textContent = theme.category;

    const head = document.createElement('div');
    head.className = 'theme-card-head';

    const title = document.createElement('h4');
    title.className = 'theme-card-title';
    title.textContent = theme.name;
    head.appendChild(title);

    if (isActive) {
      const activeTag = document.createElement('span');
      activeTag.className = 'theme-active-label';
      activeTag.textContent = 'Activo';
      head.appendChild(activeTag);
    }

    const desc = document.createElement('p');
    desc.className = 'theme-card-desc';
    desc.textContent = theme.subtitle;

    btn.append(banner, kicker, head, desc);
    frag.appendChild(btn);
  });
  themesGrid.appendChild(frag);
}

function openThemesModal() {
  renderThemesGrid();
  themesModal.classList.remove('hidden');
}

function closeThemesModal() {
  themesModal.classList.add('hidden');
}

function selectTheme(themeId) {
  sound.playUiClick();
  applyThemeVisuals(themeId);
  renderOptionsList();
  saveState(state);
  sendShared({ type: 'SET_THEME', themeId });
}

function updateWheelSize() {
  const stageRect = wheelStage.getBoundingClientRect();
  if (arcade3D?.isAvailable() && stageRect.width > 0 && stageRect.height > 0) {
    arcade3D.resize(stageRect.width, stageRect.height);
  }
  const rect = wheelStageBox.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const maxCap = window.innerHeight <= 430 ? 340 : 540;
  const size = Math.max(140, Math.floor(Math.min(rect.width, rect.height, maxCap)));
  if (Math.abs(size - wheel.logicalSize) >= 2 || wheel.canvas.width === 0) {
    wheel.resize(size);
  }
  syncStageFxAnchor();
}

// Event Listeners
hostLockBtn.addEventListener('click', () => {
  if (!isHost || isOfflineInDiscord()) return;
  sound.playUiClick();
  const nextVal = !state.hostOnlyOptions;
  state.hostOnlyOptions = nextVal;
  if (!requireSync || hasServerState) {
    saveState(state);
  }
  if (sendShared({ type: 'TOGGLE_HOST_ONLY_OPTIONS', value: nextVal })) {
    syncControlsState();
    return;
  }
  updateApp();
});

addOptionForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (wheel.isSpinning || isOptionsLockedForMe()) return;

  const value = optionInput.value.trim();
  if (!value) return;

  optionInput.value = '';
  optionInput.focus();
  sound.playUiClick();

  if (sendShared({ type: 'ADD_OPTION', option: value, weight: 1 })) {
    return;
  }

  state.options.push({ label: value, weight: 1 });
  updateApp();
});

optionsListEl.addEventListener('click', (e) => {
  if (wheel.isSpinning || isOptionsLockedForMe()) return;

  const delBtn = e.target.closest('.option-delete-btn');
  if (delBtn) {
    const idx = Number(delBtn.dataset.index);
    if (!Number.isInteger(idx) || idx < 0 || idx >= state.options.length) return;
    sound.playUiClick();
    if (sendShared({ type: 'REMOVE_OPTION', index: idx })) return;
    state.options.splice(idx, 1);
    updateApp();
    return;
  }

  const weightBtn = e.target.closest('.weight-btn');
  if (weightBtn) {
    const idx = Number(weightBtn.dataset.index);
    if (!Number.isInteger(idx) || idx < 0 || idx >= state.options.length) return;
    const delta = weightBtn.classList.contains('weight-inc-btn') ? 1 : -1;
    const nextWeight = clampWeight((state.options[idx].weight || 1) + delta);
    if (nextWeight === state.options[idx].weight) return;
    sound.playUiClick();
    if (sendShared({ type: 'SET_WEIGHT', index: idx, weight: nextWeight })) return;
    state.options[idx] = { ...state.options[idx], weight: nextWeight };
    updateApp();
  }
});

// Direct inline option editing
optionsListEl.addEventListener('focusin', (e) => {
  const input = e.target.closest('.option-inline-input');
  if (!input || isOptionsLockedForMe()) return;
  const idx = Number(input.dataset.index);
  if (Number.isInteger(idx) && state.options[idx]) {
    input.dataset.original = state.options[idx].label;
  }
});

optionsListEl.addEventListener('input', (e) => {
  const input = e.target.closest('.option-inline-input');
  if (!input || wheel.isSpinning || isOptionsLockedForMe()) return;
  const idx = Number(input.dataset.index);
  if (!Number.isInteger(idx) || idx < 0 || idx >= state.options.length) return;
  const liveLabel = input.value.trim().slice(0, 80);
  if (!liveLabel) return;
  state.options[idx] = { ...state.options[idx], label: liveLabel };
  setWheelOptions(state.options);
});

optionsListEl.addEventListener('keydown', (e) => {
  const input = e.target.closest('.option-inline-input');
  if (!input) return;
  if (e.key === 'Enter') {
    e.preventDefault();
    input.blur();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    const idx = Number(input.dataset.index);
    const prev = input.dataset.original || state.options[idx]?.label || '';
    input.value = prev;
    if (Number.isInteger(idx) && state.options[idx] && prev) {
      state.options[idx] = { ...state.options[idx], label: prev };
      setWheelOptions(state.options);
    }
    input.blur();
  }
});

optionsListEl.addEventListener('focusout', (e) => {
  const input = e.target.closest('.option-inline-input');
  if (!input || isOptionsLockedForMe()) return;
  const idx = Number(input.dataset.index);
  if (!Number.isInteger(idx) || idx < 0 || idx >= state.options.length) return;

  const original = input.dataset.original || state.options[idx].label;
  const cleaned = input.value.trim().slice(0, 80);

  if (!cleaned) {
    input.value = original;
    state.options[idx] = { ...state.options[idx], label: original };
    setWheelOptions(state.options);
    return;
  }

  input.value = cleaned;
  input.dataset.original = cleaned;
  input.setAttribute('aria-label', `Editar opción ${idx + 1}: ${cleaned}`);
  state.options[idx] = { ...state.options[idx], label: cleaned };
  setWheelOptions(state.options);

  if (cleaned !== original) {
    if (!requireSync || hasServerState) {
      saveState(state);
    }
    sendShared({ type: 'UPDATE_OPTION', index: idx, label: cleaned });
  }
});

shuffleBtn.addEventListener('click', () => {
  if (wheel.isSpinning || isOptionsLockedForMe() || state.options.length < 2) return;
  sound.playUiClick();

  const shuffled = state.options.map((o) => ({ ...o }));
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  if (sendShared({ type: 'SET_OPTIONS', options: shuffled })) return;
  state.options = shuffled;
  updateApp();
});

quickSaveBtn.addEventListener('click', () => {
  openPresetsModal(true);
});

clearBtn.addEventListener('click', () => {
  if (wheel.isSpinning || isOptionsLockedForMe() || state.options.length === 0) return;
  sound.playUiClick();
  if (sendShared({ type: 'SET_OPTIONS', options: [] })) return;
  state.options = [];
  state.royaleRound = 0;
  updateApp();
});

restoreDefaultsBtn.addEventListener('click', () => {
  if (wheel.isSpinning || isOptionsLockedForMe()) return;
  sound.playUiClick();
  const defaults = DEFAULT_OPTIONS.map((o) => ({ ...o }));
  if (sendShared({ type: 'SET_OPTIONS', options: defaults })) return;
  state.options = defaults;
  state.royaleRound = 0;
  updateApp();
});

emptyOpenPresetsBtn.addEventListener('click', () => openPresetsModal(false));

modeButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    if (wheel.isSpinning) return;
    const nextMode = btn.dataset.mode;
    if (!nextMode || nextMode === state.gameMode) return;
    sound.playUiClick();
    if (sendShared({ type: 'SET_MODE', gameMode: nextMode })) return;
    state.gameMode = nextMode;
    if (nextMode === 'royale') state.royaleRound = 0;
    updateApp();
  });
});

camButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    const camId = btn.dataset.cam;
    if (!camId || !arcade3D?.isAvailable()) return;
    sound.playUiClick();
    arcade3D.setCameraPreset(camId);
    camButtons.forEach((b) => {
      const isAct = b.dataset.cam === camId;
      b.classList.toggle('active', isAct);
      b.setAttribute('aria-checked', String(isAct));
    });
  });
});

tabListBtn.addEventListener('click', () => switchTab('list'));
tabHistoryBtn.addEventListener('click', () => switchTab('history'));

eliminationToggle.addEventListener('change', () => {
  if (state.gameMode === 'royale') return;
  const nextVal = eliminationToggle.checked;
  if (sendShared({ type: 'TOGGLE_REMOVE_WINNER', value: nextVal })) return;
  state.eliminationMode = nextVal;
  saveState(state);
});

muteBtn.addEventListener('click', () => {
  state.muted = !state.muted;
  sound.setMuted(state.muted);
  if (!state.muted) sound.unlock();
  syncSoundUI();
  saveState(state);
});

clearHistoryBtn.addEventListener('click', () => {
  if (sendShared({ type: 'CLEAR_HISTORY' })) return;
  state.history = [];
  renderHistory();
  saveState(state);
});

// 3D Mouse Perspective & Parallax Tracking on Stage
wheelStage.addEventListener('pointermove', (e) => {
  const rect = wheelStage.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
  tiltState.targetX = Math.max(-1, Math.min(1, nx));
  tiltState.targetY = Math.max(-1, Math.min(1, ny));
  schedule3DUpdate();
});

wheelStage.addEventListener('pointerleave', () => {
  tiltState.targetX = 0;
  tiltState.targetY = 0;
  schedule3DUpdate();
});

// Anime Hold-to-Charge + Instant Click Spin Button
spinBtn.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  beginCharge('button');
});
window.addEventListener('pointerup', () => {
  if (chargeState.active && chargeState.source === 'button') {
    releaseCharge('button');
  }
});
window.addEventListener('pointercancel', cancelCharge);
window.addEventListener('blur', cancelCharge);

spinBtn.addEventListener('click', () => {
  if (chargeState.suppressNextClick) return;
  startSpin(0.42);
});
spinAgainBtn.addEventListener('click', () => startSpin(0.58));

copyDiscordBtn.addEventListener('click', async () => {
  if (!lastWinner) return;
  const text = formatDiscordResult({
    label: lastWinner.label,
    probability: lastWinner.probability,
    isChampion: lastWinner.isChampion,
    mode: state.gameMode,
  });
  try {
    await navigator.clipboard.writeText(text);
    copyDiscordLabel.textContent = '¡Copiado!';
  } catch {
    copyDiscordLabel.textContent = 'Copiado listo';
  }
  setTimeout(() => {
    copyDiscordLabel.textContent = 'Copiar para Discord';
  }, 1800);
});

downloadCardBtn.addEventListener('click', () => {
  if (!lastWinner) return;
  downloadWinnerCard({
    label: lastWinner.label,
    color: lastWinner.color,
    probability: lastWinner.probability,
    isChampion: lastWinner.isChampion,
    themeId: state.themeId,
  });
});

removeWinnerBtn.addEventListener('click', () => {
  if (isOptionsLockedForMe()) {
    closeWinnerModal();
    return;
  }
  if (lastWinner && !lastWinner.removed) {
    if (
      syncClient.send({
        type: 'REMOVE_WINNER_NOW',
        index: lastWinner.index,
        label: lastWinner.label,
      })
    ) {
      lastWinner.removed = true;
      closeWinnerModal();
      return;
    }

    if (requireSync) {
      closeWinnerModal();
      return;
    }

    const idx = state.options.findIndex((o) => o.label === lastWinner.label);
    if (idx !== -1) {
      state.options.splice(idx, 1);
      lastWinner.removed = true;
      updateApp();
    }
  }
  closeWinnerModal();
});

closeModalBtn.addEventListener('click', closeWinnerModal);
closeModalX.addEventListener('click', closeWinnerModal);
winnerModal.addEventListener('click', (e) => {
  if (e.target === winnerModal) closeWinnerModal();
});

// Presets modal events
openPresetsBtn.addEventListener('click', () => openPresetsModal(false));
closePresetsBtn.addEventListener('click', closePresetsModal);
presetsModal.addEventListener('click', (e) => {
  if (e.target === presetsModal) closePresetsModal();
});

presetsGrid.addEventListener('click', (e) => {
  const card = e.target.closest('.preset-card');
  if (!card) return;
  const deck = PRESET_DECKS.find((d) => d.id === card.dataset.presetId);
  if (deck) {
    applyPresetData({ options: deck.options, gameMode: deck.mode });
  }
});

saveWheelForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const name = saveWheelInput.value.trim();
  if (!name) {
    saveWheelFeedback.textContent = 'Escribe un nombre para guardar la ruleta.';
    saveWheelFeedback.classList.remove('hidden');
    return;
  }
  if (state.options.length === 0) {
    saveWheelFeedback.textContent = 'Agrega al menos una opción antes de guardar.';
    saveWheelFeedback.classList.remove('hidden');
    return;
  }

  const entry = {
    id: `w_${Date.now().toString(36)}`,
    name,
    gameMode: state.gameMode,
    options: state.options.map((o) => ({ ...o })),
  };
  savedWheels = [entry, ...savedWheels.filter((w) => w.name !== name)].slice(0, 12);
  persistSavedWheels(savedWheels);
  saveWheelInput.value = '';
  saveWheelFeedback.textContent = `Ruleta "${name}" guardada correctamente.`;
  saveWheelFeedback.classList.remove('hidden');
  renderSavedWheels();
});

savedWheelsGrid.addEventListener('click', (e) => {
  const loadBtn = e.target.closest('.saved-load-btn');
  if (loadBtn) {
    const found = savedWheels.find((w) => w.id === loadBtn.dataset.savedId);
    if (found) {
      applyPresetData({ options: found.options, gameMode: found.gameMode });
    }
    return;
  }
  const delBtn = e.target.closest('.saved-delete-btn');
  if (delBtn) {
    savedWheels = savedWheels.filter((w) => w.id !== delBtn.dataset.savedId);
    persistSavedWheels(savedWheels);
    renderSavedWheels();
  }
});

// Themes modal events
openThemesBtn.addEventListener('click', openThemesModal);
closeThemesBtn.addEventListener('click', closeThemesModal);
themesModal.addEventListener('click', (e) => {
  if (e.target === themesModal) closeThemesModal();
});
themesGrid.addEventListener('click', (e) => {
  const card = e.target.closest('.theme-card');
  if (!card || !card.dataset.themeId) return;
  selectTheme(card.dataset.themeId);
});

// Keyboard shortcuts (Hold Space for anime charge or tap to spin, Escape to close modals)
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    cancelCharge();
    if (!winnerModal.classList.contains('hidden')) closeWinnerModal();
    if (!presetsModal.classList.contains('hidden')) closePresetsModal();
    if (!themesModal.classList.contains('hidden')) closeThemesModal();
    return;
  }

  const activeTag = document.activeElement?.tagName;
  const isTyping = activeTag === 'INPUT' || activeTag === 'TEXTAREA';
  const anyModalOpen =
    !winnerModal.classList.contains('hidden') ||
    !presetsModal.classList.contains('hidden') ||
    !themesModal.classList.contains('hidden');

  if (e.code === 'Space' && !isTyping && !anyModalOpen) {
    e.preventDefault();
    if (!e.repeat) {
      beginCharge('space');
    }
  }
});

document.addEventListener('keyup', (e) => {
  if (e.code === 'Space' && chargeState.active && chargeState.source === 'space') {
    e.preventDefault();
    releaseCharge('space');
  }
});

// Responsive HiDPI resizing
if (typeof ResizeObserver !== 'undefined') {
  const observer = new ResizeObserver(() => updateWheelSize());
  observer.observe(wheelStageBox);
  observer.observe(wheelStage);
}
window.addEventListener('resize', updateWheelSize);

// Boot
applyThemeVisuals(state.themeId || DEFAULT_THEME_ID);
// Browsers only allow audio after a gesture: unlock and preload the
// recorded sound effects on the first interaction.
['pointerdown', 'keydown'].forEach((type) =>
  window.addEventListener(type, () => sound.unlock(), { once: true, capture: true })
);

syncSoundUI();
updateApp({ syncBulkText: true });
updateWheelSize();
stageFx.start();

initDiscordEnvironment(updateDiscordStatus).then(({ isDiscord, sdk, roomId }) => {
  // Mobile clients report device heat; the 3D stage lowers its quality while hot.
  if (isDiscord && sdk) {
    sdk
      .subscribe('THERMAL_STATE_UPDATE', ({ thermal_state }) => arcade3D?.setThermalState(thermal_state))
      .catch(() => {}); // desktop/web clients may not support it
  }

  if (requireSync && !isDiscord && !hasServerState) {
    state.options = localSnapshot.options.map((o) => ({ ...o }));
    state.history = [...localSnapshot.history];
    state.gameMode = localSnapshot.gameMode;
    applyThemeVisuals(localSnapshot.themeId);
    updateApp({ syncBulkText: true });
  }
  requireSync = isDiscord;
  syncClient.connect({ isDiscord, roomId });
});
