import { DEFAULT_THEME_ID, getTheme, getThemeSlicePalette } from './utils/themes.js';
import {
  computeSliceLayout,
  easeSpinProgress,
  getWeightedWinnerIndex,
  normalizeAngle,
  normalizeOptions,
  pickWeightedSpinTarget,
} from './utils/wheel-math.js';

function secureRandomUnit() {
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    return arr[0] / 4294967296;
  }
  return Math.random();
}

// Deterministic star coordinates for Cosmic Observatory starfield overlay
const COSMIC_STARS = Array.from({ length: 42 }, (_, i) => {
  const seed = (i + 1) * 137.508;
  return {
    angle: (seed % 360) * (Math.PI / 180),
    radiusRatio: 0.34 + ((i * 29) % 58) / 100,
    size: i % 5 === 0 ? 2.2 : i % 2 === 0 ? 1.4 : 0.95,
    alpha: 0.35 + ((i * 19) % 55) / 100,
  };
});

function traceFourPointStar(ctx, x, y, outerR, innerR) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = (i * Math.PI) / 4 - Math.PI / 2;
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function tracePolygon(ctx, cx, cy, r, sides, rotationOffset = 0) {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = rotationOffset + (i / sides) * Math.PI * 2;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

// --- Neon (cyber) color helpers -------------------------------------------
const rgbCache = new Map();
function hexToRgb(hex) {
  if (rgbCache.has(hex)) return rgbCache.get(hex);
  let h = String(hex || '#000').replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16) || 0;
  const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  rgbCache.set(hex, rgb);
  return rgb;
}
function rgba(hex, a) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}
function mixHex(hex, other, t) {
  const a = hexToRgb(hex);
  const b = hexToRgb(other);
  const c = a.map((v, i) => Math.round(v + (b[i] - v) * t));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** Cheap bloom: wide translucent passes under the current path, then the core. */
function glowStroke(ctx, color, width, alpha = 1, spread = 1) {
  ctx.strokeStyle = rgba(color, 0.12 * alpha);
  ctx.lineWidth = width + 9 * spread;
  ctx.stroke();
  ctx.strokeStyle = rgba(color, 0.28 * alpha);
  ctx.lineWidth = width + 4 * spread;
  ctx.stroke();
  ctx.strokeStyle = rgba(color, alpha);
  ctx.lineWidth = width;
  ctx.stroke();
}

/** The glowing tube color for a slice: vivid fills glow in their own hue,
 *  deep fills glow in their (bright) label color. */
function neonTone(palette) {
  return luminance(palette.bg) > 0.12 ? palette.bg : palette.text;
}

export class RouletteWheel {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onTick = callbacks.onTick || (() => {});
    this.onHeartbeat = callbacks.onHeartbeat || (() => {});
    this.onPointerSliceChange = callbacks.onPointerSliceChange || (() => {});
    this.onSpinProgress = callbacks.onSpinProgress || (() => {});
    this.onComplete = callbacks.onComplete || (() => {});
    this.onCenterClick = callbacks.onCenterClick || (() => {});
    this.onHubPointerDown = callbacks.onHubPointerDown || null;
    this.onHubPointerUp = callbacks.onHubPointerUp || null;
    this.onRenderFrame = callbacks.onRenderFrame || null;

    this.external3DMode = false;
    this.spinSpeedRatio = 0;
    this.options = [];
    this.layout = [];
    this.themeId = DEFAULT_THEME_ID;
    this.angle = 0;
    this.logicalSize = 420;
    this.dpr = 1;

    this.isSpinning = false;
    this.isDramatic = false;
    this.spinStartTime = 0;
    this.spinDuration = 4800;
    this.startAngle = 0;
    this.targetAngle = 0;
    this.lastSliceIndex = -1;
    this.lastHeartbeatAt = 0;
    this.pendingWinner = null;

    this.winnerHighlightIndex = -1;
    this.celebrationProgress = 0;
    this.isCelebrating = false;
    this.celebrationStart = 0;
    this.sparks = [];

    this.pointerAngle = 0;
    this.pointerVelocity = 0;
    this.isHoveringHub = false;

    // 3D depth & anime charge state
    this.tiltX = 0;
    this.tiltY = 0;
    this.extrudeX = 0;
    this.extrudeY = 13.5;
    this.chargeLevel = 0;
    this.isCharging = false;
    this.isHubPressing = false;

    this.isDragging = false;
    this.dragStartAngle = 0;
    this.dragLastAngle = 0;
    this.dragDeltaAccum = 0;

    this.rafId = null;
    this.lastFrameTime = 0;

    this.animate = this.animate.bind(this);
    this.handlePointerMove = this.handlePointerMove.bind(this);
    this.handlePointerDown = this.handlePointerDown.bind(this);
    this.handlePointerUp = this.handlePointerUp.bind(this);
    this.handleClick = this.handleClick.bind(this);

    this.canvas.addEventListener('pointermove', this.handlePointerMove);
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointerup', this.handlePointerUp);
    this.canvas.addEventListener('pointerleave', () => {
      if (this.isHoveringHub) {
        this.isHoveringHub = false;
        this.canvas.style.cursor = 'default';
        if (!this.isSpinning) this.draw();
      }
    });
    this.canvas.addEventListener('click', this.handleClick);
  }

  setExternal3DMode(enabled) {
    this.external3DMode = Boolean(enabled);
    if (this.external3DMode) {
      this.emitRenderSnapshot();
    } else {
      this.draw();
    }
  }

  emitRenderSnapshot() {
    if (!this.onRenderFrame) return;
    this.onRenderFrame({
      angle: this.angle,
      pointerAngle: this.pointerAngle,
      chargeLevel: this.chargeLevel,
      isCharging: this.isCharging,
      isSpinning: this.isSpinning,
      spinSpeedRatio: this.spinSpeedRatio,
      isCelebrating: this.isCelebrating,
      celebrationProgress: this.celebrationProgress,
      winnerHighlightIndex: this.winnerHighlightIndex,
    });
  }

  nudgeAngle(diff) {
    if (this.isSpinning || this.options.length < 2 || !Number.isFinite(diff)) return;
    this.angle = normalizeAngle(this.angle + diff);
    this.reportPointerSlice();
    this.draw();
  }

  setTheme(themeId) {
    this.themeId = themeId || DEFAULT_THEME_ID;
    this.reportPointerSlice();
    this.draw();
  }

  setOptions(options) {
    this.options = normalizeOptions(options);
    this.layout = computeSliceLayout(this.options);
    this.winnerHighlightIndex = -1;
    this.isCelebrating = false;
    if (!this.isSpinning) {
      this.reportPointerSlice();
      this.draw();
    }
  }

  resize(size) {
    const clampedSize = Math.max(120, Math.floor(size));
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.logicalSize = clampedSize;
    this.dpr = dpr;

    this.canvas.width = Math.round(clampedSize * dpr);
    this.canvas.height = Math.round(clampedSize * dpr);
    this.canvas.style.width = `${clampedSize}px`;
    this.canvas.style.height = `${clampedSize}px`;

    this.draw();
  }

  getGeometry() {
    const size = this.logicalSize;
    const cx = size / 2;
    const topSpace = Math.max(20, size * 0.068);
    const cy = size / 2 + topSpace * 0.28;
    const maxR = Math.min(cx - 10, size - cy - 10, cy - topSpace * 0.65);
    const outerRimR = Math.max(46, maxR);
    const rimThickness = Math.max(10, outerRimR * 0.078);
    const wheelR = outerRimR - rimThickness;
    const hubR = Math.max(23, wheelR * 0.19);

    return { size, cx, cy, outerRimR, rimThickness, wheelR, hubR };
  }

  getLocalPoint(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  }

  isPointInHub(clientX, clientY) {
    const { x, y } = this.getLocalPoint(clientX, clientY);
    const { cx, cy, hubR } = this.getGeometry();
    return (x - cx) ** 2 + (y - cy) ** 2 <= hubR * hubR;
  }

  isPointOnWheel(clientX, clientY) {
    const { x, y } = this.getLocalPoint(clientX, clientY);
    const { cx, cy, outerRimR, hubR } = this.getGeometry();
    const distSq = (x - cx) ** 2 + (y - cy) ** 2;
    return distSq > hubR * hubR && distSq <= outerRimR * outerRimR;
  }

  set3DState({ rotateX = 0, rotateY = 0, extrudeX = 0, extrudeY = 10.5 }) {
    const changed =
      Math.abs(rotateX - this.tiltX) > 0.08 ||
      Math.abs(rotateY - this.tiltY) > 0.08 ||
      Math.abs(extrudeX - this.extrudeX) > 0.08 ||
      Math.abs(extrudeY - this.extrudeY) > 0.08;
    this.tiltX = rotateX;
    this.tiltY = rotateY;
    this.extrudeX = extrudeX;
    this.extrudeY = extrudeY;
    if (changed && !this.rafId) {
      this.draw();
    }
  }

  setChargeState(level, isCharging) {
    this.chargeLevel = Math.max(0, Math.min(1, Number(level) || 0));
    this.isCharging = Boolean(isCharging);
    if (this.isCharging && !this.rafId) {
      this.lastFrameTime = performance.now();
      this.rafId = requestAnimationFrame(this.animate);
    } else if (!this.isCharging && !this.rafId) {
      this.draw();
    }
  }

  handlePointerDown(e) {
    if (this.isSpinning || this.options.length < 2) return;
    if (this.isPointInHub(e.clientX, e.clientY)) {
      if (this.onHubPointerDown) {
        this.isHubPressing = true;
        this.onHubPointerDown(e);
      }
      return;
    }
    if (!this.isPointOnWheel(e.clientX, e.clientY)) return;
    const { x, y } = this.getLocalPoint(e.clientX, e.clientY);
    const { cx, cy } = this.getGeometry();
    this.isDragging = true;
    this.dragStartAngle = Math.atan2(y - cy, x - cx);
    this.dragLastAngle = this.dragStartAngle;
    this.dragDeltaAccum = 0;
    this.canvas.style.cursor = 'grabbing';
  }

  handlePointerMove(e) {
    const canSpin = !this.isSpinning && this.options.length >= 2;

    if (this.isDragging && canSpin) {
      const { x, y } = this.getLocalPoint(e.clientX, e.clientY);
      const { cx, cy } = this.getGeometry();
      const current = Math.atan2(y - cy, x - cx);
      let diff = current - this.dragLastAngle;
      if (diff > Math.PI) diff -= Math.PI * 2;
      if (diff < -Math.PI) diff += Math.PI * 2;
      this.dragLastAngle = current;
      this.dragDeltaAccum += Math.abs(diff);
      this.angle = normalizeAngle(this.angle + diff);
      this.reportPointerSlice();
      this.draw();
      return;
    }

    const overHub = canSpin && this.isPointInHub(e.clientX, e.clientY);
    const overWheel = canSpin && !overHub && this.isPointOnWheel(e.clientX, e.clientY);

    if (overHub !== this.isHoveringHub) {
      this.isHoveringHub = overHub;
      if (!this.isSpinning) this.draw();
    }
    this.canvas.style.cursor = overHub ? 'pointer' : overWheel ? 'grab' : 'default';
  }

  handlePointerUp() {
    if (this.isHubPressing) {
      this.isHubPressing = false;
      if (this.onHubPointerUp) {
        this.onHubPointerUp();
      }
      return;
    }
    if (!this.isDragging) return;
    this.isDragging = false;
    this.canvas.style.cursor = 'default';
    if (this.dragDeltaAccum > 0.22 && !this.isSpinning && this.options.length >= 2) {
      this.onCenterClick();
    }
    this.dragDeltaAccum = 0;
  }

  handleClick(e) {
    if (this.onHubPointerDown) return;
    if (!this.isSpinning && this.options.length >= 2 && this.isPointInHub(e.clientX, e.clientY)) {
      this.onCenterClick();
    }
  }

  setAngle(angle) {
    if (this.isSpinning || typeof angle !== 'number' || !Number.isFinite(angle)) return;
    this.angle = angle;
    this.reportPointerSlice();
    this.draw();
  }

  reportPointerSlice() {
    if (this.layout.length === 0) {
      this.onPointerSliceChange(null);
      return;
    }
    const idx = getWeightedWinnerIndex(this.angle, this.options);
    if (idx < 0 || idx >= this.layout.length) return;
    const slice = this.layout[idx];
    const palette = getThemeSlicePalette(this.themeId, idx, this.layout.length);
    this.onPointerSliceChange({
      index: idx,
      label: slice.label,
      weight: slice.weight,
      probability: slice.probability,
      color: palette.bg,
    });
  }

  spawnPointerSparks(count, intensity = 1) {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const { cx, cy, outerRimR } = this.getGeometry();
    const theme = getTheme(this.themeId);
    const shape = theme.wheel.particleShape || 'spark';
    const originX = cx;
    const originY = cy - outerRimR + 6;

    for (let i = 0; i < count; i++) {
      const a = -Math.PI * 0.15 - Math.random() * Math.PI * 0.7;
      const spd = (shape === 'petal' ? 45 + Math.random() * 90 : 60 + Math.random() * 145) * intensity;
      const altColor = theme.wheel.bulbAlt || theme.confetti[i % theme.confetti.length];
      this.sparks.push({
        x: originX + (Math.random() - 0.5) * 14,
        y: originY + (Math.random() - 0.5) * 6,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        size: shape === 'petal' ? 4.2 + Math.random() * 3.2 : 2 + Math.random() * 2.6,
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 8,
        life: 0,
        maxLife: shape === 'petal' ? 0.8 + Math.random() * 0.5 : 0.36 + Math.random() * 0.34,
        color: i % 3 === 0 ? altColor : theme.wheel.sparkColor,
        shape,
      });
    }
  }

  startSyncedSpin({
    startRotation,
    targetRotation,
    duration,
    elapsedMs = 0,
    dramatic = false,
    winner = null,
  }) {
    if (this.options.length < 2) return false;

    const safeElapsed = Math.max(0, Number(elapsedMs) || 0);
    const now = performance.now();

    this.startAngle = startRotation;
    this.targetAngle = targetRotation;
    this.spinDuration = Math.max(150, duration);
    this.isDramatic = Boolean(dramatic);
    this.spinStartTime = now - safeElapsed;
    this.lastFrameTime = now;
    this.lastHeartbeatAt = 0;
    this.pendingWinner = winner;
    this.winnerHighlightIndex = -1;
    this.isCelebrating = false;
    this.sparks = [];

    const initialT = Math.min(1, safeElapsed / this.spinDuration);
    this.angle =
      this.startAngle +
      (this.targetAngle - this.startAngle) * easeSpinProgress(initialT, this.isDramatic);
    this.isSpinning = true;
    this.isHoveringHub = false;
    this.canvas.style.cursor = 'default';
    this.lastSliceIndex = getWeightedWinnerIndex(this.angle, this.options);
    this.reportPointerSlice();

    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = requestAnimationFrame(this.animate);
    return true;
  }

  spin({ dramatic = false } = {}) {
    if (this.isSpinning || this.options.length < 2) return false;

    const result = pickWeightedSpinTarget(this.angle, this.options, {
      dramatic,
      randomUnit: secureRandomUnit,
    });
    if (!result) return false;

    const now = performance.now();
    this.startAngle = result.startRotation;
    this.targetAngle = result.targetRotation;
    this.spinDuration = result.duration;
    this.isDramatic = Boolean(dramatic);
    this.spinStartTime = now;
    this.lastFrameTime = now;
    this.lastHeartbeatAt = 0;
    this.pendingWinner = null;
    this.winnerHighlightIndex = -1;
    this.isCelebrating = false;
    this.sparks = [];
    this.isSpinning = true;
    this.isHoveringHub = false;
    this.canvas.style.cursor = 'default';
    this.lastSliceIndex = getWeightedWinnerIndex(this.angle, this.options);
    this.reportPointerSlice();

    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = requestAnimationFrame(this.animate);
    return true;
  }

  animate(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;

    const count = this.options.length;

    if (this.isSpinning) {
      const elapsed = now - this.spinStartTime;
      const t = Math.min(1, elapsed / this.spinDuration);
      const eased = easeSpinProgress(t, this.isDramatic);

      this.angle = this.startAngle + (this.targetAngle - this.startAngle) * eased;
      const liveSpeedRatio = Math.pow(1 - t, 1.85);
      this.spinSpeedRatio = liveSpeedRatio;
      this.onSpinProgress(t, liveSpeedRatio);

      const currentIdx = getWeightedWinnerIndex(this.angle, this.options);
      if (currentIdx !== this.lastSliceIndex && currentIdx >= 0) {
        this.lastSliceIndex = currentIdx;
        const speedRatio = Math.pow(1 - t, 2.0);
        this.onTick(speedRatio);
        this.reportPointerSlice();

        const kick = -(0.3 + 0.24 * speedRatio);
        this.pointerAngle = Math.min(this.pointerAngle, kick);
        this.pointerVelocity = -4.0 - 4.8 * speedRatio;
        if (speedRatio > 0.25) {
          this.spawnPointerSparks(2, 0.55 + speedRatio * 0.6);
        }
      }

      if (this.isDramatic && t > 0.58 && t < 0.96) {
        const beatInterval = 520 - (t - 0.58) * 450;
        if (now - this.lastHeartbeatAt > Math.max(240, beatInterval)) {
          this.lastHeartbeatAt = now;
          this.onHeartbeat(Math.min(1, (t - 0.58) / 0.38));
        }
      }

      if (t >= 1) {
        this.angle = this.targetAngle;
        this.isSpinning = false;
        this.spinSpeedRatio = 0;
        this.onSpinProgress(1, 0);
        const winnerIdx = getWeightedWinnerIndex(this.angle, this.options);
        const slice = this.layout[winnerIdx];
        const palette = getThemeSlicePalette(this.themeId, winnerIdx, count);
        const resolvedWinner = this.pendingWinner || {
          index: winnerIdx,
          label: slice?.label || this.options[winnerIdx]?.label || '',
          weight: slice?.weight || 1,
          probability: slice?.probability || 0,
          color: palette.bg,
        };
        this.pendingWinner = null;
        this.winnerHighlightIndex = resolvedWinner.index;
        this.isCelebrating = true;
        this.celebrationStart = now;
        this.celebrationProgress = 0;
        this.spawnPointerSparks(20, 1.35);
        this.reportPointerSlice();
        this.onComplete(resolvedWinner);
      }
    }

    if (this.isCelebrating) {
      this.celebrationProgress = Math.min(1, (now - this.celebrationStart) / 1400);
      if (this.celebrationProgress >= 1) {
        this.isCelebrating = false;
      }
    }

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life += dt;
      if (s.life >= s.maxLife) {
        this.sparks.splice(i, 1);
        continue;
      }
      const grav =
        s.shape === 'bubble'
          ? -95
          : s.shape === 'ember'
            ? -65
            : s.shape === 'petal'
              ? 110
              : 260;
      s.vy += grav * dt;
      if (s.shape === 'petal' || s.shape === 'bubble') {
        s.x += (s.vx + Math.sin(s.life * 8) * 26) * dt;
      } else {
        s.x += s.vx * dt;
      }
      s.y += s.vy * dt;
      s.rot += s.rotSpeed * dt;
    }

    const springK = 230;
    const damping = 19;
    const accel = -springK * this.pointerAngle - damping * this.pointerVelocity;
    this.pointerVelocity += accel * dt;
    this.pointerAngle += this.pointerVelocity * dt;
    this.pointerAngle = Math.max(-0.64, Math.min(0.24, this.pointerAngle));

    this.draw(now);

    const pointerSettled =
      Math.abs(this.pointerAngle) < 0.003 && Math.abs(this.pointerVelocity) < 0.02;

    if (
      this.isSpinning ||
      this.isCelebrating ||
      this.isCharging ||
      this.sparks.length > 0 ||
      !pointerSettled
    ) {
      this.rafId = requestAnimationFrame(this.animate);
    } else {
      this.pointerAngle = 0;
      this.pointerVelocity = 0;
      this.rafId = null;
      this.draw(now);
    }
  }

  fitLabel(ctx, text, maxWidth, baseFontSize, fontFamily, allowTwoLines = false) {
    let fontSize = baseFontSize;
    const minFont = Math.max(8.5, baseFontSize * 0.58);

    ctx.font = `700 ${fontSize}px ${fontFamily}`;
    if (ctx.measureText(text).width <= maxWidth) {
      return { lines: [text], fontSize };
    }

    while (ctx.measureText(text).width > maxWidth && fontSize > minFont) {
      fontSize -= 0.5;
      ctx.font = `700 ${fontSize}px ${fontFamily}`;
    }
    if (ctx.measureText(text).width <= maxWidth) {
      return { lines: [text], fontSize };
    }

    if (allowTwoLines && text.includes(' ')) {
      const words = text.split(' ');
      let bestSplit = null;
      let bestDiff = Infinity;
      for (let i = 1; i < words.length; i++) {
        const l1 = words.slice(0, i).join(' ');
        const l2 = words.slice(i).join(' ');
        const diff = Math.abs(l1.length - l2.length);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestSplit = [l1, l2];
        }
      }
      if (bestSplit) {
        let twoLineFont = Math.min(baseFontSize * 0.86, Math.max(9, fontSize + 1.5));
        const minTwoLine = Math.max(8, baseFontSize * 0.52);
        ctx.font = `700 ${twoLineFont}px ${fontFamily}`;
        while (
          (ctx.measureText(bestSplit[0]).width > maxWidth ||
            ctx.measureText(bestSplit[1]).width > maxWidth) &&
          twoLineFont > minTwoLine
        ) {
          twoLineFont -= 0.5;
          ctx.font = `700 ${twoLineFont}px ${fontFamily}`;
        }
        const fitSingle = (line) => {
          let t = line;
          while (t.length > 1 && ctx.measureText(`${t}…`).width > maxWidth) {
            t = t.slice(0, -1);
          }
          return ctx.measureText(line).width <= maxWidth ? line : `${t}…`;
        };
        return { lines: [fitSingle(bestSplit[0]), fitSingle(bestSplit[1])], fontSize: twoLineFont };
      }
    }

    let trimmed = text;
    while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
      trimmed = trimmed.slice(0, -1);
    }
    return { lines: [`${trimmed}…`], fontSize };
  }

  draw(now = performance.now()) {
    if (this.external3DMode) {
      this.emitRenderSnapshot();
      return;
    }
    const ctx = this.ctx;
    if (!ctx) return;

    const theme = getTheme(this.themeId);
    const wTheme = theme.wheel;
    const fontFamily = theme.fontFamily;
    const geom = this.getGeometry();
    const { size, outerRimR, rimThickness, wheelR, hubR } = geom;
    // Kinetic charge micro-vibration when holding anime charge
    const jitterAmp = this.isCharging ? this.chargeLevel * 2.4 : 0;
    const cx = geom.cx + (jitterAmp ? Math.sin(now * 0.085) * jitterAmp : 0);
    const cy = geom.cy + (jitterAmp ? Math.cos(now * 0.098) * jitterAmp : 0);

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    // 1. Radiant Halo (intensifies dramatically during anime charge & celebration)
    ctx.save();
    const auraBoost = this.isCelebrating
      ? 0.34 + Math.sin(this.celebrationProgress * Math.PI) * 0.28
      : this.isCharging
        ? 0.24 + this.chargeLevel * 0.48
        : this.isSpinning
          ? 0.28
          : 0.2;
    const haloRadius = outerRimR + 18 + (this.isCharging ? this.chargeLevel * 12 : 0);
    const haloGrad = ctx.createRadialGradient(cx, cy, wheelR * 0.62, cx, cy, haloRadius);
    haloGrad.addColorStop(0, wTheme.auraColor);
    haloGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.globalAlpha = Math.min(0.82, auraBoost);
    ctx.fillStyle = haloGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, haloRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 2. Dynamic 3D Grounded Pedestal Shadow (shifts with perspective tilt)
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx + this.extrudeX * 1.45, cy + this.extrudeY * 1.55, outerRimR, 0, Math.PI * 2);
    ctx.fillStyle = theme.appearance === 'light' ? 'rgba(65, 32, 35, 0.22)' : 'rgba(2, 4, 8, 0.72)';
    ctx.shadowColor = theme.appearance === 'light' ? 'rgba(65, 32, 35, 0.3)' : 'rgba(0, 0, 0, 0.8)';
    ctx.shadowBlur = 24;
    ctx.fill();
    ctx.restore();

    // 2b. Physical 3D Extruded Cylindrical Drum / Sidewall Thickness
    this.draw3DExtrusion(ctx, cx, cy, outerRimR, wTheme, theme);

    // 3. Theme-Specific Outer Rim Architecture
    this.drawRim(ctx, cx, cy, outerRimR, rimThickness, wheelR, wTheme);

    const count = this.layout.length;

    if (count === 0) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, wheelR, 0, Math.PI * 2);
      ctx.fillStyle = wTheme.innerBackdrop;
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = wTheme.innerBezel;
      ctx.globalAlpha = 0.6;
      ctx.stroke();

      ctx.globalAlpha = 1;
      ctx.fillStyle = wTheme.hubTextActive;
      ctx.font = `600 13px ${fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Agrega opciones para comenzar', cx, cy + hubR + 28);
      ctx.restore();
    } else {
      const isNeon = wTheme.rimStyle === 'cyber';

      // 4. Weighted Slices
      for (let i = 0; i < count; i++) {
        const slice = this.layout[i];
        const start = this.angle + slice.startAngle;
        const end = this.angle + slice.endAngle;
        const palette = getThemeSlicePalette(this.themeId, i, count);
        const isWinnerDim =
          this.winnerHighlightIndex >= 0 &&
          !this.isSpinning &&
          this.winnerHighlightIndex !== i;

        if (isNeon) {
          this.drawNeonSlice(ctx, cx, cy, wheelR, hubR, start, end, palette, count, {
            dim: isWinnerDim,
            win: this.winnerHighlightIndex === i && !this.isSpinning,
          });
          continue;
        }

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, wheelR, start, end);
        ctx.closePath();
        ctx.fillStyle = palette.bg;
        ctx.fill();

        if (isWinnerDim) {
          ctx.fillStyle = theme.appearance === 'light' ? 'rgba(35, 20, 22, 0.22)' : 'rgba(0, 0, 0, 0.36)';
          ctx.fill();
        } else if (this.winnerHighlightIndex === i && !this.isSpinning) {
          ctx.fillStyle = 'rgba(255, 250, 225, 0.16)';
          ctx.fill();
        }

        if (count > 1) {
          ctx.lineWidth =
            count > 24
              ? 1
              : wTheme.rimStyle === 'deco'
                ? 2.8
                : wTheme.rimStyle === 'cyber' || wTheme.rimStyle === 'magma'
                  ? 2.2
                  : 2;
          ctx.strokeStyle =
            wTheme.rimStyle === 'cyber'
              ? 'rgba(0, 240, 255, 0.45)'
              : wTheme.rimStyle === 'magma'
                ? 'rgba(255, 118, 28, 0.65)'
                : wTheme.rimStyle === 'deco'
                  ? '#e6bd57'
                  : wTheme.rimStyle === 'carnival'
                    ? 'rgba(255, 255, 255, 0.85)'
                    : wTheme.rimStyle === 'lacquer'
                      ? 'rgba(92, 32, 36, 0.32)'
                      : 'rgba(12, 8, 5, 0.72)';
          ctx.stroke();

          if (count <= 32 && wTheme.rimStyle !== 'cyber' && wTheme.rimStyle !== 'carnival') {
            ctx.lineWidth = wTheme.rimStyle === 'deco' ? 1 : 0.85;
            ctx.strokeStyle =
              wTheme.rimStyle === 'deco'
                ? 'rgba(255, 248, 210, 0.72)'
                : wTheme.rimStyle === 'magma'
                  ? 'rgba(255, 224, 130, 0.5)'
                  : wTheme.rimStyle === 'lacquer'
                    ? 'rgba(255, 245, 232, 0.55)'
                    : 'rgba(255, 234, 175, 0.34)';
            ctx.stroke();
          }
        }
        ctx.restore();
      }

      // 5. Theme-Specific Slice Surface Texture & Motifs
      this.drawSliceOverlay(ctx, cx, cy, wheelR, hubR, wTheme);
      if (isNeon) this.drawNeonDividers(ctx, cx, cy, wheelR, hubR, count, now);

      // 6. Auto-fitted Slice Labels
      const pointerLen = Math.max(15, outerRimR * 0.18);
      const pointerOverlap = Math.max(0, pointerLen - rimThickness - 2);
      const outerTextR = Math.min(
        wheelR * (count > 26 ? 0.91 : 0.86),
        wheelR - pointerOverlap * 0.82
      );
      const innerTextR = hubR + Math.max(12, wheelR * 0.09);
      const maxTextWidth = Math.max(24, outerTextR - innerTextR);

      for (let i = 0; i < count; i++) {
        const slice = this.layout[i];
        const midAngle = this.angle + slice.midAngle;
        const normMid = normalizeAngle(midAngle);
        const isLeftHalf = normMid > Math.PI / 2 && normMid < (Math.PI * 3) / 2;
        const palette = getThemeSlicePalette(this.themeId, i, count);

        const chordCheckR = innerTextR + maxTextWidth * 0.42;
        const chordHeight =
          count === 1
            ? wheelR * 0.25
            : 2 * chordCheckR * Math.sin(Math.min(slice.arc, Math.PI * 0.8) / 2);
        const maxFontByChord = chordHeight * 0.54;
        const maxFontByWheel = wheelR * (wTheme.rimStyle === 'cyber' ? 0.082 : 0.088);
        const baseFontSize = Math.max(6.5, Math.min(17, maxFontByWheel, maxFontByChord));

        ctx.save();
        ctx.translate(cx, cy);
        if (isLeftHalf) {
          ctx.rotate(midAngle + Math.PI);
          ctx.textAlign = 'left';
        } else {
          ctx.rotate(midAngle);
          ctx.textAlign = 'right';
        }
        ctx.textBaseline = 'middle';

        const displayLabel = slice.weight > 1 ? `${slice.label} · ${slice.weight}×` : slice.label;
        const allowTwoLines = chordHeight >= 36;
        const { lines, fontSize } = this.fitLabel(
          ctx,
          displayLabel,
          maxTextWidth,
          baseFontSize,
          fontFamily,
          allowTwoLines
        );
        ctx.font = `700 ${fontSize}px ${fontFamily}`;

        const xPos = isLeftHalf ? -outerTextR : outerTextR;

        if (isNeon) {
          // Neon-sign lettering: soft colored bloom + bright core
          const tone = neonTone(palette);
          const dimmed = this.winnerHighlightIndex >= 0 && !this.isSpinning && this.winnerHighlightIndex !== i;
          ctx.globalAlpha = dimmed ? 0.45 : 1;
          const drawLines = () => {
            if (lines.length === 2) {
              const lineOffset = fontSize * 0.62;
              ctx.fillText(lines[0], xPos, -lineOffset);
              ctx.fillText(lines[1], xPos, lineOffset);
            } else {
              ctx.fillText(lines[0], xPos, 0);
            }
          };
          if (count <= 24 && !this.isSpinning) {
            ctx.shadowColor = rgba(tone, 0.95);
            ctx.shadowBlur = Math.max(6, fontSize * 0.7);
            ctx.fillStyle = rgba(tone, 0.9);
            drawLines();
            ctx.shadowBlur = 0;
          }
          if (this.isSpinning) {
            ctx.fillStyle = rgba(tone, 0.35);
            ctx.save();
            ctx.lineWidth = 3;
            ctx.strokeStyle = rgba(tone, 0.35);
            lines.forEach((line, li) => {
              const y = lines.length === 2 ? (li ? 1 : -1) * fontSize * 0.62 : 0;
              ctx.strokeText(line, xPos, y);
            });
            ctx.restore();
          }
          ctx.fillStyle = mixHex(tone, '#ffffff', 0.62);
          drawLines();
          ctx.restore();
          continue;
        }

        const isDarkInk =
          palette.text.startsWith('#0') ||
          palette.text.startsWith('#1') ||
          palette.text.startsWith('#2') ||
          palette.text.startsWith('#3');
        if (!isDarkInk) {
          ctx.shadowColor = 'rgba(8, 4, 2, 0.78)';
          ctx.shadowBlur = 3;
          ctx.shadowOffsetY = 1;
        }

        ctx.fillStyle = palette.text;
        if (lines.length === 2) {
          const lineOffset = fontSize * 0.62;
          ctx.fillText(lines[0], xPos, -lineOffset);
          ctx.fillText(lines[1], xPos, lineOffset);
        } else {
          ctx.fillText(lines[0], xPos, 0);
        }
        ctx.restore();
      }

      // 7. Theme-Specific Rim Studs / LED Bars / Blossoms / Stars / Diamonds
      this.drawRimStuds(ctx, cx, cy, wheelR, rimThickness, count, wTheme, now);

      // 7b. Dynamic 3D Specular Sheen & Rim Gloss (reacts to 3D tilt angle)
      this.draw3DSpecularSweep(ctx, cx, cy, wheelR, hubR, wTheme, theme);
    }

    // 8. Celebration shockwave ring
    if (this.isCelebrating) {
      const waveR = hubR + (outerRimR - hubR) * this.celebrationProgress;
      const waveAlpha = Math.max(0, 1 - this.celebrationProgress) * 0.72;
      ctx.save();
      if (wTheme.hubStyle === 'reactor') {
        tracePolygon(ctx, cx, cy, waveR, 8, Math.PI / 8);
      } else {
        ctx.beginPath();
        ctx.arc(cx, cy, waveR, 0, Math.PI * 2);
      }
      ctx.lineWidth = 3.5 * (1 - this.celebrationProgress * 0.6);
      ctx.strokeStyle = wTheme.sparkColor;
      ctx.globalAlpha = waveAlpha;
      ctx.stroke();
      ctx.restore();
    }

    // 9. Theme-Specific Center Hub
    this.drawCenterHub(ctx, cx, cy, hubR, wTheme, fontFamily);

    // 9b. Live Anime Ki Charge Arc around Hub & Outer Rim Glow
    if (this.chargeLevel > 0.02) {
      ctx.save();
      const startA = -Math.PI / 2;
      const endA = startA + Math.PI * 2 * this.chargeLevel;
      ctx.beginPath();
      ctx.arc(cx, cy, hubR + 5.5, startA, endA);
      ctx.lineWidth = 4.2;
      ctx.lineCap = 'round';
      ctx.strokeStyle = this.chargeLevel > 0.84 ? '#ffffff' : wTheme.sparkColor;
      ctx.shadowColor = wTheme.sparkColor;
      ctx.shadowBlur = 14 + this.chargeLevel * 12;
      ctx.stroke();

      // Energized plasma rim shimmer during high charge
      ctx.beginPath();
      ctx.arc(cx, cy, outerRimR + 1.5, 0, Math.PI * 2);
      ctx.lineWidth = 2 + this.chargeLevel * 3.2;
      ctx.strokeStyle = wTheme.sparkColor;
      ctx.globalAlpha = 0.25 + this.chargeLevel * 0.65;
      ctx.stroke();
      ctx.restore();
    }

    // 10. Theme-Specific Particles (sparks / pixels / petals / stars / diamonds)
    this.drawParticles(ctx);

    // 11. Theme-Specific Pointer
    this.drawPointer(ctx, cx, cy, outerRimR, rimThickness, wTheme);
  }

  draw3DExtrusion(ctx, cx, cy, outerRimR, wTheme, theme) {
    const steps = 10;
    const ex = this.extrudeX;
    const ey = this.extrudeY;
    const isOctagon = wTheme.rimStyle === 'cyber';
    const isLight = theme.appearance === 'light';

    ctx.save();
    for (let i = steps; i >= 1; i--) {
      const frac = i / steps;
      const dx = ex * frac;
      const dy = ey * frac;
      const shadeGrad = ctx.createLinearGradient(
        cx - outerRimR + dx,
        cy + dy,
        cx + outerRimR + dx,
        cy + dy
      );
      if (isLight) {
        shadeGrad.addColorStop(0, wTheme.rimStops[3] || '#7c324a');
        shadeGrad.addColorStop(0.32, wTheme.rimStops[1] || '#d97b97');
        shadeGrad.addColorStop(0.55, wTheme.rimStops[2] || '#a84562');
        shadeGrad.addColorStop(1, '#3d1522');
      } else {
        shadeGrad.addColorStop(0, '#07060a');
        shadeGrad.addColorStop(0.28, wTheme.rimStops[3] || '#3a2414');
        shadeGrad.addColorStop(0.52, wTheme.rimStops[2] || '#6b4722');
        shadeGrad.addColorStop(0.76, wTheme.rimStops[3] || '#2c1a0e');
        shadeGrad.addColorStop(1, '#040407');
      }

      if (isOctagon) {
        tracePolygon(ctx, cx + dx, cy + dy, outerRimR + 1, 8, Math.PI / 8);
      } else {
        ctx.beginPath();
        ctx.arc(cx + dx, cy + dy, outerRimR, 0, Math.PI * 2);
      }
      ctx.fillStyle = shadeGrad;
      ctx.fill();

      // Subtle bevel rim highlight along bottom lip of the 3D drum
      if (i === steps || i === Math.floor(steps * 0.5)) {
        ctx.lineWidth = i === steps ? 1.5 : 1;
        ctx.strokeStyle =
          i === steps
            ? isLight
              ? 'rgba(72, 24, 38, 0.45)'
              : 'rgba(0, 0, 0, 0.72)'
            : wTheme.sparkColor;
        ctx.globalAlpha = i === steps ? 0.85 : 0.24;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
    ctx.restore();
  }

  draw3DSpecularSweep(ctx, cx, cy, wheelR, hubR, wTheme, theme) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, wheelR - 1, 0, Math.PI * 2);
    ctx.clip();

    // Dynamic specular highlight band that glides across the disc as you tilt in 3D
    const shiftX = -this.tiltY * (wheelR * 0.042);
    const shiftY = this.tiltX * (wheelR * 0.036);
    const sheenGrad = ctx.createLinearGradient(
      cx - wheelR * 0.9 + shiftX,
      cy - wheelR * 0.9 + shiftY,
      cx + wheelR * 0.9 + shiftX,
      cy + wheelR * 0.9 + shiftY
    );
    const peakAlpha = theme.appearance === 'light' ? 0.22 : 0.16;
    sheenGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
    sheenGrad.addColorStop(0.36, 'rgba(255, 255, 255, 0)');
    sheenGrad.addColorStop(0.49, `rgba(255, 252, 240, ${peakAlpha})`);
    sheenGrad.addColorStop(0.56, 'rgba(255, 255, 255, 0)');
    sheenGrad.addColorStop(1, 'rgba(0, 0, 0, 0.14)');
    ctx.fillStyle = sheenGrad;
    ctx.fillRect(cx - wheelR, cy - wheelR, wheelR * 2, wheelR * 2);

    // Subtle 3D dome concave inner shadow near outer rim for physical depth
    const bevelGrad = ctx.createRadialGradient(
      cx - this.tiltY * 2.2,
      cy - this.tiltX * 2.2,
      hubR,
      cx,
      cy,
      wheelR
    );
    bevelGrad.addColorStop(0, 'rgba(255, 255, 255, 0.06)');
    bevelGrad.addColorStop(0.76, 'rgba(0, 0, 0, 0)');
    bevelGrad.addColorStop(1, theme.appearance === 'light' ? 'rgba(60, 22, 34, 0.18)' : 'rgba(0, 0, 0, 0.34)');
    ctx.fillStyle = bevelGrad;
    ctx.fillRect(cx - wheelR, cy - wheelR, wheelR * 2, wheelR * 2);

    ctx.restore();
  }

  /** Smoked-glass slice tinted by its color, lit from the rim by a neon tube. */
  drawNeonSlice(ctx, cx, cy, wheelR, hubR, start, end, palette, count, { dim, win }) {
    const tone = neonTone(palette);
    const boost = win ? 1.45 : dim ? 0.45 : 1;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, wheelR, start, end);
    ctx.closePath();

    // Dark glass that brightens toward the rim (pre-mixed into one opaque gradient)
    const base = mixHex(palette.bg, '#03050b', 0.62);
    const tint = ctx.createRadialGradient(cx, cy, hubR * 0.6, cx, cy, wheelR);
    tint.addColorStop(0, mixHex(base, palette.bg, 0.12 * boost));
    tint.addColorStop(0.5, mixHex(base, palette.bg, 0.3 * boost));
    tint.addColorStop(0.84, mixHex(base, tone, 0.5 * boost));
    tint.addColorStop(1, mixHex(base, tone, Math.min(1, 0.78 * boost)));
    ctx.fillStyle = tint;
    ctx.fill();
    ctx.restore();
  }

  /** Pre-renders the parts of the neon glass that don't rotate, once per size. */
  getNeonGlassLayer(wheelR, hubR) {
    if (typeof document === 'undefined') return null;
    const key = `${wheelR.toFixed(1)}|${hubR.toFixed(1)}|${this.dpr}`;
    if (this.neonGlass?.key === key) return this.neonGlass.canvas;

    const d = wheelR * 2;
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(d * this.dpr);
    canvas.height = Math.ceil(d * this.dpr);
    const g = canvas.getContext('2d');
    g.scale(this.dpr, this.dpr);
    const c = wheelR;

    g.beginPath();
    g.arc(c, c, wheelR, 0, Math.PI * 2);
    g.clip();

    // Holographic HUD reticle rings
    g.strokeStyle = 'rgba(0, 240, 255, 0.2)';
    g.lineWidth = 1;
    [0.42, 0.68, 0.94].forEach((ratio, idx) => {
      g.beginPath();
      g.setLineDash(idx === 1 ? [8, 6] : []);
      g.arc(c, c, wheelR * ratio, 0, Math.PI * 2);
      g.stroke();
    });
    g.setLineDash([]);

    // Soft core glow
    const vignette = g.createRadialGradient(c, c, hubR, c, c, wheelR);
    vignette.addColorStop(0, 'rgba(0, 229, 255, 0.12)');
    vignette.addColorStop(0.65, 'rgba(0, 0, 0, 0)');
    vignette.addColorStop(1, 'rgba(2, 6, 18, 0.12)');
    g.fillStyle = vignette;
    g.fillRect(0, 0, d, d);

    // CRT scanlines
    g.fillStyle = 'rgba(0, 0, 0, 0.16)';
    for (let y = 0; y < d; y += 3) g.fillRect(0, y, d, 1);

    // Glass sheen across the top-left
    const sheen = g.createLinearGradient(0, 0, wheelR * 1.2, wheelR * 1.2);
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.13)');
    sheen.addColorStop(0.45, 'rgba(255, 255, 255, 0.03)');
    sheen.addColorStop(0.46, 'rgba(255, 255, 255, 0)');
    g.fillStyle = sheen;
    g.fillRect(0, 0, d, d);

    // Inner shadow at the rim for depth
    const depth = g.createRadialGradient(c, c, wheelR * 0.82, c, c, wheelR);
    depth.addColorStop(0, 'rgba(0, 0, 0, 0)');
    depth.addColorStop(1, 'rgba(0, 0, 0, 0.28)');
    g.fillStyle = depth;
    g.fillRect(0, 0, d, d);

    this.neonGlass = { key, canvas };
    return canvas;
  }

  /** Glowing spokes, idle radar sweep and per-slice neon tubes (these rotate). */
  drawNeonDividers(ctx, cx, cy, wheelR, hubR, count, now) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, wheelR, 0, Math.PI * 2);
    ctx.clip();

    // Glowing spokes
    if (count > 1) {
      ctx.lineCap = 'round';
      for (let i = 0; i < count; i++) {
        const a = this.angle + this.layout[i].startAngle;
        const x1 = cx + Math.cos(a) * (hubR + 4);
        const y1 = cy + Math.sin(a) * (hubR + 4);
        const x2 = cx + Math.cos(a) * wheelR;
        const y2 = cy + Math.sin(a) * wheelR;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        if (count <= 24) glowStroke(ctx, '#00f0ff', 2.4, 0.6, 0.6);
        ctx.strokeStyle = 'rgba(220, 253, 255, 0.85)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    // Slow sweeping radar beam while idle, faster while spinning
    const sweep = ((now || 0) / (this.isSpinning ? 600 : 3800)) % (Math.PI * 2);
    const beam = ctx.createConicGradient && !this.isSpinning
      ? ctx.createConicGradient(sweep, cx, cy)
      : null;
    if (beam) {
      beam.addColorStop(0, 'rgba(0, 240, 255, 0.1)');
      beam.addColorStop(0.06, 'rgba(0, 240, 255, 0)');
      beam.addColorStop(0.94, 'rgba(0, 240, 255, 0)');
      beam.addColorStop(1, 'rgba(0, 240, 255, 0.1)');
      ctx.fillStyle = beam;
      ctx.fillRect(cx - wheelR, cy - wheelR, wheelR * 2, wheelR * 2);
    }

    // Neon tubes hugging the rim, one per slice (inset so neighbours don't merge)
    ctx.lineCap = 'round';
    for (let i = 0; i < count; i++) {
      const slice = this.layout[i];
      const start = this.angle + slice.startAngle;
      const end = this.angle + slice.endAngle;
      const span = end - start;
      const inset = Math.min(span * 0.18, 0.04);
      if (span <= inset * 2.2) continue;
      const palette = getThemeSlicePalette(this.themeId, i, count);
      const tone = neonTone(palette);
      const hasWinner = this.winnerHighlightIndex >= 0 && !this.isSpinning;
      const win = hasWinner && this.winnerHighlightIndex === i;
      const dim = hasWinner && !win;
      ctx.beginPath();
      ctx.arc(cx, cy, wheelR - 6, start + inset, end - inset);
      if (count <= 24 && !dim) {
        glowStroke(ctx, tone, win ? 5 : 3.6, 1, win ? 1.6 : 1);
      } else {
        ctx.strokeStyle = rgba(tone, dim ? 0.3 : 1);
        ctx.lineWidth = count > 24 ? 2 : 3.6;
        ctx.stroke();
      }
      ctx.strokeStyle = `rgba(255, 255, 255, ${dim ? 0.2 : 0.8})`;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    ctx.restore();
  }

  drawRim(ctx, cx, cy, outerRimR, rimThickness, wheelR, wTheme) {
    ctx.save();
    const rimGrad = ctx.createRadialGradient(
      cx - outerRimR * 0.22,
      cy - outerRimR * 0.22,
      wheelR * 0.82,
      cx,
      cy,
      outerRimR
    );
    rimGrad.addColorStop(0, wTheme.rimStops[0]);
    rimGrad.addColorStop(0.55, wTheme.rimStops[1]);
    rimGrad.addColorStop(1, wTheme.rimStops[2]);

    ctx.beginPath();
    ctx.arc(cx, cy, outerRimR, 0, Math.PI * 2);
    ctx.fillStyle = rimGrad;
    ctx.fill();

    // Outer metallic or neon trim
    const outerTrimGrad = ctx.createLinearGradient(
      cx - outerRimR,
      cy - outerRimR,
      cx + outerRimR,
      cy + outerRimR
    );
    outerTrimGrad.addColorStop(0, wTheme.outerTrimStops[0]);
    outerTrimGrad.addColorStop(0.35, wTheme.outerTrimStops[1]);
    outerTrimGrad.addColorStop(0.7, wTheme.outerTrimStops[2]);
    outerTrimGrad.addColorStop(1, wTheme.outerTrimStops[3]);
    ctx.lineWidth = Math.max(2.6, rimThickness * 0.16);
    ctx.strokeStyle = outerTrimGrad;
    ctx.stroke();

    if (wTheme.rimStyle === 'cyber') {
      // Bloom on the outer neon trim
      ctx.save();
      ctx.strokeStyle = 'rgba(0, 229, 255, 0.1)';
      ctx.lineWidth = 14;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(0, 229, 255, 0.2)';
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.restore();

      // Brushed carbon micro-ticks around the rim body
      const tIn = wheelR + rimThickness * 0.3;
      const tOut = wheelR + rimThickness * 0.7;
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(120, 200, 255, 0.12)';
      for (let i = 0; i < 64; i++) {
        const a = (i / 64) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * tIn, cy + Math.sin(a) * tIn);
        ctx.lineTo(cx + Math.cos(a) * tOut, cy + Math.sin(a) * tOut);
        ctx.stroke();
      }

      // Tactical segmented armor notches at 8 cardinal points
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        ctx.beginPath();
        ctx.arc(cx, cy, outerRimR - 2, a - 0.1, a + 0.1);
        ctx.lineWidth = 3;
        ctx.strokeStyle = i % 2 === 0 ? '#00f0ff' : '#ff2e7a';
        ctx.stroke();
      }
    } else if (wTheme.rimStyle === 'lacquer') {
      // Japanese ivory-wood inlaid groove + delicate gold hairline
      ctx.beginPath();
      ctx.arc(cx, cy, wheelR + rimThickness * 0.78, 0, Math.PI * 2);
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = 'rgba(255, 240, 218, 0.55)';
      ctx.stroke();
    } else if (wTheme.rimStyle === 'astrolabe') {
      // Fine astronomical 72-degree graduation marks + orbital outer track
      const tickIn = wheelR + rimThickness * 0.14;
      const tickOut = wheelR + rimThickness * 0.88;
      for (let i = 0; i < 72; i++) {
        const a = (i / 72) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * tickIn, cy + Math.sin(a) * tickIn);
        ctx.lineTo(
          cx + Math.cos(a) * (i % 6 === 0 ? tickOut : wheelR + rimThickness * 0.44),
          cy + Math.sin(a) * (i % 6 === 0 ? tickOut : wheelR + rimThickness * 0.44)
        );
        ctx.lineWidth = i % 6 === 0 ? 1.4 : 0.65;
        ctx.strokeStyle = i % 6 === 0 ? 'rgba(255, 232, 168, 0.55)' : 'rgba(180, 208, 255, 0.25)';
        ctx.stroke();
      }
    } else if (wTheme.rimStyle === 'deco') {
      // Polished Monte Carlo mahogany & Art Deco fluted gold bowl rim
      const midR = wheelR + rimThickness * 0.5;
      ctx.beginPath();
      ctx.arc(cx, cy, wheelR + rimThickness * 0.18, 0, Math.PI * 2);
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = 'rgba(255, 236, 168, 0.72)';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, wheelR + rimThickness * 0.84, 0, Math.PI * 2);
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = 'rgba(255, 236, 168, 0.65)';
      ctx.stroke();

      for (let i = 0; i < 48; i++) {
        const a1 = (i / 48) * Math.PI * 2;
        const a2 = ((i + 0.5) / 48) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a1) * (midR - 3.5), cy + Math.sin(a1) * (midR - 3.5));
        ctx.lineTo(cx + Math.cos(a2) * (midR + 3.5), cy + Math.sin(a2) * (midR + 3.5));
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(255, 234, 158, 0.48)';
        ctx.stroke();
      }
    } else if (wTheme.rimStyle === 'porthole') {
      // Heavy riveted bronze submarine porthole ring
      ctx.beginPath();
      ctx.arc(cx, cy, wheelR + rimThickness * 0.82, 0, Math.PI * 2);
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = 'rgba(232, 196, 135, 0.55)';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, wheelR + rimThickness * 0.18, 0, Math.PI * 2);
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = 'rgba(59, 232, 216, 0.52)';
      ctx.stroke();

      // Secondary bronze flange bolts between pearls
      const boltR = wheelR + rimThickness * 0.5;
      for (let i = 0; i < 16; i++) {
        const a = ((i + 0.5) / 16) * Math.PI * 2;
        const bx = cx + Math.cos(a) * boltR;
        const by = cy + Math.sin(a) * boltR;
        ctx.beginPath();
        ctx.arc(bx, by, 2.2, 0, Math.PI * 2);
        ctx.fillStyle = '#291c0e';
        ctx.fill();
        ctx.lineWidth = 0.8;
        ctx.strokeStyle = 'rgba(232, 196, 135, 0.65)';
        ctx.stroke();
      }
    } else if (wTheme.rimStyle === 'magma') {
      // Hammered volcanic obsidian rim with glowing incandescent lava fissures
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        const innerR = wheelR + rimThickness * 0.12;
        const midR = wheelR + rimThickness * 0.54;
        const outerR = wheelR + rimThickness * 0.88;
        const jitter = i % 2 === 0 ? 0.045 : -0.045;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * innerR, cy + Math.sin(a) * innerR);
        ctx.lineTo(cx + Math.cos(a + jitter) * midR, cy + Math.sin(a + jitter) * midR);
        ctx.lineTo(cx + Math.cos(a - jitter * 0.5) * outerR, cy + Math.sin(a - jitter * 0.5) * outerR);
        ctx.lineWidth = i % 3 === 0 ? 1.8 : 1.1;
        ctx.strokeStyle = i % 3 === 0 ? 'rgba(255, 196, 77, 0.82)' : 'rgba(255, 92, 20, 0.62)';
        ctx.stroke();
      }
    } else if (wTheme.rimStyle === 'carnival') {
      // Glossy alternating pastel candy-cane striped carnival rim
      const stripeCount = 32;
      for (let i = 0; i < stripeCount; i++) {
        const a1 = (i / stripeCount) * Math.PI * 2;
        const a2 = ((i + 1) / stripeCount) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(cx, cy, outerRimR - 1.5, a1, a2);
        ctx.arc(cx, cy, wheelR + 1, a2, a1, true);
        ctx.closePath();
        ctx.fillStyle = i % 2 === 0 ? '#ff6284' : '#fff9f2';
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(cx, cy, outerRimR - 1.5, 0, Math.PI * 2);
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    } else {
      // Imperial Oak compass ticks
      const tickInner = wheelR + rimThickness * 0.18;
      const tickOuter = wheelR + rimThickness * 0.82;
      ctx.strokeStyle = 'rgba(255, 236, 185, 0.2)';
      for (let i = 0; i < 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        ctx.lineWidth = i % 4 === 0 ? 1.25 : 0.6;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * tickInner, cy + Math.sin(a) * tickInner);
        ctx.lineTo(cx + Math.cos(a) * tickOuter, cy + Math.sin(a) * tickOuter);
        ctx.stroke();
      }
    }

    // Inner bezel ring framing slices
    ctx.beginPath();
    ctx.arc(cx, cy, wheelR + 1.5, 0, Math.PI * 2);
    ctx.fillStyle = wTheme.innerBackdrop;
    ctx.fill();
    ctx.lineWidth = Math.max(2, rimThickness * 0.13);
    ctx.strokeStyle = wTheme.innerBezel;
    if (wTheme.rimStyle === 'cyber') {
      glowStroke(ctx, wTheme.innerBezel, ctx.lineWidth, 1, 0.8);
    } else {
      ctx.stroke();
    }
    ctx.restore();
  }

  drawSliceOverlay(ctx, cx, cy, wheelR, hubR, wTheme) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, wheelR, 0, Math.PI * 2);
    ctx.clip();

    if (wTheme.sliceTexture === 'hud-grid') {
      // Static glass layer (reticle, vignette, scanlines, sheen, rim shadow), cached
      const layer = this.getNeonGlassLayer(wheelR, hubR);
      if (layer) ctx.drawImage(layer, cx - wheelR, cy - wheelR, wheelR * 2, wheelR * 2);
    } else if (wTheme.sliceTexture === 'washi') {
      // Sunlit warm rice-paper softness & delicate gold inner rings
      const washiGrad = ctx.createRadialGradient(
        cx - wheelR * 0.2,
        cy - wheelR * 0.2,
        hubR,
        cx,
        cy,
        wheelR
      );
      washiGrad.addColorStop(0, 'rgba(255, 250, 242, 0.16)');
      washiGrad.addColorStop(0.78, 'rgba(255, 245, 232, 0.04)');
      washiGrad.addColorStop(1, 'rgba(92, 32, 36, 0.16)');
      ctx.fillStyle = washiGrad;
      ctx.fillRect(cx - wheelR, cy - wheelR, wheelR * 2, wheelR * 2);

      [0.34, 0.95].forEach((ratio) => {
        ctx.beginPath();
        ctx.arc(cx, cy, wheelR * ratio, 0, Math.PI * 2);
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(255, 236, 200, 0.45)';
        ctx.stroke();
      });
    } else if (wTheme.sliceTexture === 'starfield') {
      // Rotating constellation starfield & celestial orbital tracks
      COSMIC_STARS.forEach((star) => {
        const a = this.angle + star.angle;
        const sx = cx + Math.cos(a) * (wheelR * star.radiusRatio);
        const sy = cy + Math.sin(a) * (wheelR * star.radiusRatio);
        ctx.fillStyle = `rgba(255, 245, 215, ${star.alpha})`;
        if (star.size > 1.8) {
          traceFourPointStar(ctx, sx, sy, star.size * 1.9, star.size * 0.6);
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(sx, sy, star.size, 0, Math.PI * 2);
          ctx.fill();
        }
      });

      [0.38, 0.72, 0.94].forEach((ratio, idx) => {
        ctx.beginPath();
        ctx.arc(cx, cy, wheelR * ratio, 0, Math.PI * 2);
        ctx.lineWidth = idx === 2 ? 1.2 : 0.75;
        ctx.strokeStyle = 'rgba(244, 203, 119, 0.24)';
        ctx.stroke();
      });
    } else if (wTheme.sliceTexture === 'velvet-pockets') {
      // Opulent Monte Carlo roulette velvet luster & brass pocket track
      const feltGrad = ctx.createRadialGradient(
        cx - wheelR * 0.15,
        cy - wheelR * 0.2,
        hubR,
        cx,
        cy,
        wheelR
      );
      feltGrad.addColorStop(0, 'rgba(6, 18, 12, 0.34)');
      feltGrad.addColorStop(0.42, 'rgba(255, 240, 182, 0.14)');
      feltGrad.addColorStop(0.84, 'rgba(0, 0, 0, 0.04)');
      feltGrad.addColorStop(1, 'rgba(4, 16, 10, 0.42)');
      ctx.fillStyle = feltGrad;
      ctx.fillRect(cx - wheelR, cy - wheelR, wheelR * 2, wheelR * 2);

      // Subtle darker outer pocket collar for authentic European roulette depth
      ctx.beginPath();
      ctx.arc(cx, cy, wheelR * 0.935, 0, Math.PI * 2);
      ctx.lineWidth = wheelR * 0.12;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.16)';
      ctx.stroke();

      // Double champagne-gold roulette pocket separator bands
      [0.34, 0.87, 0.96].forEach((ratio) => {
        ctx.beginPath();
        ctx.arc(cx, cy, wheelR * ratio, 0, Math.PI * 2);
        ctx.lineWidth = ratio === 0.87 ? 2 : 1.1;
        ctx.strokeStyle = ratio === 0.87 ? 'rgba(250, 224, 138, 0.72)' : 'rgba(250, 224, 138, 0.45)';
        ctx.stroke();
      });

      // Tiny gold diamond fret pins at each slice divider on the outer pocket band
      this.layout.forEach((slice) => {
        const a = this.angle + slice.startAngle;
        const px = cx + Math.cos(a) * (wheelR * 0.915);
        const py = cy + Math.sin(a) * (wheelR * 0.915);
        ctx.beginPath();
        ctx.arc(px, py, 2.2, 0, Math.PI * 2);
        ctx.fillStyle = '#fff3c4';
        ctx.fill();
      });
    } else if (wTheme.sliceTexture === 'caustics') {
      // Bioluminescent abyssal caustic light rings & floating plankton specks
      const waterGrad = ctx.createRadialGradient(
        cx,
        cy - wheelR * 0.3,
        hubR * 0.5,
        cx,
        cy,
        wheelR
      );
      waterGrad.addColorStop(0, 'rgba(130, 255, 243, 0.18)');
      waterGrad.addColorStop(0.6, 'rgba(12, 74, 94, 0.06)');
      waterGrad.addColorStop(1, 'rgba(2, 16, 24, 0.45)');
      ctx.fillStyle = waterGrad;
      ctx.fillRect(cx - wheelR, cy - wheelR, wheelR * 2, wheelR * 2);

      [0.45, 0.74, 0.93].forEach((ratio, idx) => {
        ctx.beginPath();
        ctx.setLineDash(idx === 1 ? [12, 8] : []);
        ctx.arc(cx, cy, wheelR * ratio, 0, Math.PI * 2);
        ctx.lineWidth = idx === 2 ? 1.3 : 0.85;
        ctx.strokeStyle = 'rgba(130, 255, 243, 0.24)';
        ctx.stroke();
      });
      ctx.setLineDash([]);

      COSMIC_STARS.slice(0, 24).forEach((dot) => {
        const a = this.angle + dot.angle;
        const sx = cx + Math.cos(a) * (wheelR * dot.radiusRatio);
        const sy = cy + Math.sin(a) * (wheelR * dot.radiusRatio);
        ctx.beginPath();
        ctx.arc(sx, sy, dot.size * 1.15, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(130, 255, 243, ${dot.alpha * 0.65})`;
        ctx.lineWidth = 0.8;
        ctx.stroke();
      });
    } else if (wTheme.sliceTexture === 'ember') {
      // Volcanic forge molten underglow & charred outer soot edge
      const forgeGrad = ctx.createRadialGradient(cx, cy, hubR, cx, cy, wheelR);
      forgeGrad.addColorStop(0, 'rgba(255, 145, 36, 0.28)');
      forgeGrad.addColorStop(0.5, 'rgba(255, 82, 18, 0.06)');
      forgeGrad.addColorStop(1, 'rgba(8, 4, 4, 0.48)');
      ctx.fillStyle = forgeGrad;
      ctx.fillRect(cx - wheelR, cy - wheelR, wheelR * 2, wheelR * 2);

      [0.36, 0.94].forEach((ratio) => {
        ctx.beginPath();
        ctx.arc(cx, cy, wheelR * ratio, 0, Math.PI * 2);
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = 'rgba(255, 168, 56, 0.36)';
        ctx.stroke();
      });
    } else if (wTheme.sliceTexture === 'stripes') {
      // Sunny pastel glossy enamel highlight + crisp white carnival scalloped trim
      const glossGrad = ctx.createRadialGradient(
        cx - wheelR * 0.24,
        cy - wheelR * 0.28,
        hubR * 0.4,
        cx,
        cy,
        wheelR
      );
      glossGrad.addColorStop(0, 'rgba(255, 255, 255, 0.24)');
      glossGrad.addColorStop(0.55, 'rgba(255, 255, 255, 0.04)');
      glossGrad.addColorStop(1, 'rgba(82, 34, 62, 0.12)');
      ctx.fillStyle = glossGrad;
      ctx.fillRect(cx - wheelR, cy - wheelR, wheelR * 2, wheelR * 2);

      ctx.beginPath();
      ctx.arc(cx, cy, wheelR * 0.94, 0, Math.PI * 2);
      ctx.setLineDash([4, 6]);
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      // Imperial lacquered oak varnish
      const varnishGrad = ctx.createRadialGradient(
        cx - wheelR * 0.18,
        cy - wheelR * 0.18,
        hubR,
        cx,
        cy,
        wheelR
      );
      varnishGrad.addColorStop(0, 'rgba(12, 6, 3, 0.32)');
      varnishGrad.addColorStop(0.38, 'rgba(255, 240, 200, 0.1)');
      varnishGrad.addColorStop(0.84, 'rgba(0, 0, 0, 0.04)');
      varnishGrad.addColorStop(1, 'rgba(10, 5, 2, 0.42)');
      ctx.fillStyle = varnishGrad;
      ctx.fillRect(cx - wheelR, cy - wheelR, wheelR * 2, wheelR * 2);

      [0.36, 0.93].forEach((ratio) => {
        ctx.beginPath();
        ctx.arc(cx, cy, wheelR * ratio, 0, Math.PI * 2);
        ctx.lineWidth = 0.85;
        ctx.strokeStyle = 'rgba(255, 232, 165, 0.18)';
        ctx.stroke();
      });
    }

    ctx.restore();
  }

  drawRimStuds(ctx, cx, cy, wheelR, rimThickness, count, wTheme, now) {
    const pegDist = wheelR + rimThickness * 0.5;
    const chasePhase = Math.floor((now || 0) / (this.isSpinning ? 65 : 280));
    const studCount = wTheme.studStyle === 'led-bars' ? 16 : 16;

    for (let i = 0; i < studCount; i++) {
      const pegAngle = (i / studCount) * Math.PI * 2;
      const px = cx + Math.cos(pegAngle) * pegDist;
      const py = cy + Math.sin(pegAngle) * pegDist;
      const isLit = this.isCelebrating
        ? (i + Math.floor(this.celebrationProgress * 10)) % 2 === 0
        : this.isSpinning
          ? (i + chasePhase) % 3 === 0
          : i % 2 === 0;

      ctx.save();
      if (wTheme.studStyle === 'led-bars') {
        // Segmented glowing neon arc dashes
        const arcHalf = 0.075;
        const barColor = i % 2 === 0 ? wTheme.bulbOn : wTheme.bulbAlt || wTheme.bulbOn;
        ctx.beginPath();
        ctx.arc(cx, cy, pegDist, pegAngle - arcHalf, pegAngle + arcHalf);
        ctx.lineWidth = Math.max(3, rimThickness * 0.24);
        ctx.lineCap = 'butt';
        ctx.strokeStyle = isLit ? barColor : wTheme.bulbOff;
        if (isLit) {
          ctx.shadowColor = barColor;
          ctx.shadowBlur = 10;
        }
        ctx.stroke();
      } else if (wTheme.studStyle === 'blossoms') {
        // 5-petal cherry blossom studs
        const r = Math.max(3.2, Math.min(5.2, rimThickness * 0.28));
        ctx.translate(px, py);
        ctx.rotate(pegAngle);
        if (isLit) {
          ctx.shadowColor = wTheme.bulbGlow;
          ctx.shadowBlur = 7;
        }
        ctx.fillStyle = isLit ? '#fff5f7' : '#f4bac8';
        for (let p = 0; p < 5; p++) {
          const pa = (p * Math.PI * 2) / 5;
          ctx.beginPath();
          ctx.arc(Math.cos(pa) * r * 0.55, Math.sin(pa) * r * 0.55, r * 0.42, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.3, 0, Math.PI * 2);
        ctx.fillStyle = '#e8b95b';
        ctx.fill();
      } else if (wTheme.studStyle === 'stars') {
        // 4-point celestial star studs
        const r = Math.max(3.8, Math.min(6, rimThickness * 0.32));
        if (isLit) {
          ctx.shadowColor = wTheme.bulbGlow;
          ctx.shadowBlur = 10;
        }
        traceFourPointStar(ctx, px, py, r, r * 0.34);
        ctx.fillStyle = isLit ? '#ffffff' : wTheme.bulbOff;
        ctx.fill();
      } else if (wTheme.studStyle === 'diamonds') {
        // Monte Carlo alternating champagne diamond & emerald deflectors
        const r = Math.max(3.6, Math.min(5.6, rimThickness * 0.3));
        ctx.translate(px, py);
        ctx.rotate(pegAngle + Math.PI / 4);
        if (isLit) {
          ctx.shadowColor = wTheme.bulbGlow;
          ctx.shadowBlur = 10;
        }
        ctx.fillStyle = i % 4 === 0 ? '#18d483' : isLit ? '#fff9db' : wTheme.bulbOff;
        ctx.fillRect(-r * 0.72, -r * 0.72, r * 1.44, r * 1.44);
        ctx.lineWidth = 0.9;
        ctx.strokeStyle = '#241406';
        ctx.strokeRect(-r * 0.72, -r * 0.72, r * 1.44, r * 1.44);
      } else if (wTheme.studStyle === 'pearls') {
        // Glowing bioluminescent abyssal pearls in bronze bezels
        const pegR = Math.max(3.2, Math.min(5.2, rimThickness * 0.28));
        if (isLit) {
          ctx.shadowColor = wTheme.bulbGlow;
          ctx.shadowBlur = 11;
        }
        const pearlGrad = ctx.createRadialGradient(
          px - pegR * 0.3,
          py - pegR * 0.3,
          pegR * 0.1,
          px,
          py,
          pegR
        );
        pearlGrad.addColorStop(0, '#ffffff');
        pearlGrad.addColorStop(0.5, isLit ? wTheme.bulbOn : '#32a8a0');
        pearlGrad.addColorStop(1, '#0c3b47');
        ctx.beginPath();
        ctx.arc(px, py, pegR, 0, Math.PI * 2);
        ctx.fillStyle = pearlGrad;
        ctx.fill();
        ctx.lineWidth = 1.1;
        ctx.strokeStyle = '#c9934b';
        ctx.stroke();
      } else if (wTheme.studStyle === 'embers') {
        // Incandescent molten forge ember gems
        const r = Math.max(3.5, Math.min(5.5, rimThickness * 0.3));
        ctx.translate(px, py);
        ctx.rotate(pegAngle);
        if (isLit) {
          ctx.shadowColor = wTheme.bulbGlow;
          ctx.shadowBlur = 12;
        }
        ctx.beginPath();
        ctx.moveTo(r * 1.1, 0);
        ctx.lineTo(0, r * 0.65);
        ctx.lineTo(-r * 1.1, 0);
        ctx.lineTo(0, -r * 0.65);
        ctx.closePath();
        ctx.fillStyle = isLit ? '#ffe680' : '#ff5e14';
        ctx.fill();
        ctx.lineWidth = 0.8;
        ctx.strokeStyle = '#1c0c09';
        ctx.stroke();
      } else if (wTheme.studStyle === 'marquee') {
        // Bright glossy carnival marquee lightbulbs
        const pegR = Math.max(3.6, Math.min(5.4, rimThickness * 0.3));
        if (isLit) {
          ctx.shadowColor = wTheme.bulbGlow;
          ctx.shadowBlur = 10;
        }
        ctx.beginPath();
        ctx.arc(px, py, pegR, 0, Math.PI * 2);
        ctx.fillStyle = isLit ? '#fffef0' : '#ffd88a';
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = '#d93860';
        ctx.stroke();
      } else {
        // Classic Imperial brass lantern bulbs
        const pegR = Math.max(2.6, Math.min(4.6, rimThickness * 0.25));
        if (isLit) {
          ctx.shadowColor = wTheme.bulbGlow;
          ctx.shadowBlur = this.isSpinning || this.isCelebrating ? 10 : 5;
        }
        const pegGrad = ctx.createRadialGradient(
          px - pegR * 0.28,
          py - pegR * 0.28,
          pegR * 0.1,
          px,
          py,
          pegR
        );
        pegGrad.addColorStop(0, isLit ? '#ffffff' : wTheme.bulbOn);
        pegGrad.addColorStop(0.55, isLit ? wTheme.bulbOn : wTheme.bulbOff);
        pegGrad.addColorStop(1, '#3d280d');
        ctx.beginPath();
        ctx.arc(px, py, pegR, 0, Math.PI * 2);
        ctx.fillStyle = pegGrad;
        ctx.fill();
        ctx.lineWidth = 0.85;
        ctx.strokeStyle = 'rgba(10, 6, 3, 0.8)';
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  drawCenterHub(ctx, cx, cy, hubR, wTheme, fontFamily) {
    const canSpin = this.options.length >= 2 && !this.isSpinning;
    const stops = this.isHoveringHub ? wTheme.hubHoverStops : wTheme.hubIdleStops;
    const ringStops = canSpin ? wTheme.hubRingActive : wTheme.hubRingIdle;

    ctx.save();

    if (wTheme.hubStyle === 'reactor') {
      // Octagonal Armored Cyber Reactor Core
      tracePolygon(ctx, cx, cy, hubR + 6, 8, Math.PI / 8);
      ctx.fillStyle = '#050810';
      ctx.shadowColor = 'rgba(0, 240, 255, 0.35)';
      ctx.shadowBlur = 14;
      ctx.fill();
      ctx.shadowBlur = 0;

      const hubGrad = ctx.createRadialGradient(cx, cy, hubR * 0.15, cx, cy, hubR);
      hubGrad.addColorStop(0, stops[0]);
      hubGrad.addColorStop(1, stops[1]);
      tracePolygon(ctx, cx, cy, hubR, 8, Math.PI / 8);
      ctx.fillStyle = hubGrad;
      ctx.fill();

      ctx.lineWidth = Math.max(2.4, hubR * 0.1);
      ctx.strokeStyle = canSpin ? '#00f0ff' : ringStops[0];
      if (canSpin) {
        ctx.shadowColor = '#00f0ff';
        ctx.shadowBlur = this.isHoveringHub ? 22 : 14;
      }
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Pulsing reactor core glow
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 520);
      const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, hubR * 0.9);
      core.addColorStop(0, `rgba(0, 240, 255, ${canSpin ? 0.16 + pulse * 0.14 : 0.06})`);
      core.addColorStop(1, 'rgba(0, 240, 255, 0)');
      tracePolygon(ctx, cx, cy, hubR * 0.92, 8, Math.PI / 8);
      ctx.fillStyle = core;
      ctx.fill();

      // Inner glowing cyber energy arcs
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + 0.2;
        ctx.beginPath();
        ctx.arc(cx, cy, hubR * 0.74, a, a + 0.95);
        ctx.lineWidth = 2;
        ctx.strokeStyle = i % 2 === 0 ? 'rgba(0, 240, 255, 0.65)' : 'rgba(255, 46, 122, 0.65)';
        ctx.stroke();
      }
    } else if (wTheme.hubStyle === 'kamon') {
      // 8-Petal Scalloped Japanese Kamon Crest
      ctx.fillStyle = '#9e1c27';
      ctx.shadowColor = 'rgba(72, 20, 25, 0.35)';
      ctx.shadowBlur = 10;
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        ctx.beginPath();
        ctx.arc(
          cx + Math.cos(a) * (hubR * 0.66),
          cy + Math.sin(a) * (hubR * 0.66),
          hubR * 0.48,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
      ctx.shadowBlur = 0;

      const hubGrad = ctx.createRadialGradient(cx - hubR * 0.2, cy - hubR * 0.2, 2, cx, cy, hubR);
      hubGrad.addColorStop(0, stops[0]);
      hubGrad.addColorStop(1, stops[1]);
      ctx.beginPath();
      ctx.arc(cx, cy, hubR * 0.92, 0, Math.PI * 2);
      ctx.fillStyle = hubGrad;
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = '#d9a45b';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, hubR * 0.76, 0, Math.PI * 2);
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(201, 42, 56, 0.45)';
      ctx.stroke();
    } else if (wTheme.hubStyle === 'eclipse') {
      // Celestial Solar Eclipse Sunburst Medallion
      const rayCount = 12;
      ctx.fillStyle = canSpin ? '#e3b459' : '#5b668c';
      ctx.shadowColor = 'rgba(244, 203, 119, 0.45)';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      for (let i = 0; i < rayCount * 2; i++) {
        const r = i % 2 === 0 ? hubR + 8 : hubR * 0.88;
        const a = (i * Math.PI) / rayCount;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.shadowBlur = 0;

      const hubGrad = ctx.createRadialGradient(cx - hubR * 0.2, cy - hubR * 0.2, 2, cx, cy, hubR);
      hubGrad.addColorStop(0, stops[0]);
      hubGrad.addColorStop(1, stops[1]);
      ctx.beginPath();
      ctx.arc(cx, cy, hubR * 0.92, 0, Math.PI * 2);
      ctx.fillStyle = hubGrad;
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = '#fff0c4';
      ctx.stroke();
    } else if (wTheme.hubStyle === 'roulette-turret' || wTheme.hubStyle === 'deco-chip') {
      // Iconic Monte Carlo 4-Spoke Brass Roulette Turret (rotates with wheel!)
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(this.angle + Math.PI / 4);
      const spokeLen = hubR * 1.38;
      const spokeGrad = ctx.createLinearGradient(-spokeLen, 0, spokeLen, 0);
      spokeGrad.addColorStop(0, '#c9972e');
      spokeGrad.addColorStop(0.5, '#fff4c4');
      spokeGrad.addColorStop(1, '#a6761b');
      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = 8;

      for (let i = 0; i < 4; i++) {
        ctx.save();
        ctx.rotate((i * Math.PI) / 2);
        ctx.fillStyle = spokeGrad;
        ctx.fillRect(-3.4, -spokeLen, 6.8, spokeLen * 2);
        ctx.lineWidth = 0.9;
        ctx.strokeStyle = '#3d2408';
        ctx.strokeRect(-3.4, -spokeLen, 6.8, spokeLen * 2);

        // Polished brass turret finial spheres
        ctx.beginPath();
        ctx.arc(0, -spokeLen, Math.max(5.5, hubR * 0.16), 0, Math.PI * 2);
        const knobGrad = ctx.createRadialGradient(-2, -spokeLen - 2, 1, 0, -spokeLen, 7);
        knobGrad.addColorStop(0, '#ffffff');
        knobGrad.addColorStop(0.45, '#f5d77f');
        knobGrad.addColorStop(1, '#7d5210');
        ctx.fillStyle = knobGrad;
        ctx.fill();
        ctx.strokeStyle = '#2e1a05';
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();

      // Central beveled brass collar + deep emerald enamel cap
      ctx.beginPath();
      ctx.arc(cx, cy, hubR + 3, 0, Math.PI * 2);
      const capRing = ctx.createLinearGradient(cx - hubR, cy - hubR, cx + hubR, cy + hubR);
      capRing.addColorStop(0, '#fff7d1');
      capRing.addColorStop(0.5, '#d9ab43');
      capRing.addColorStop(1, '#78510f');
      ctx.fillStyle = capRing;
      ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
      ctx.shadowBlur = 10;
      ctx.fill();
      ctx.shadowBlur = 0;

      const innerCap = ctx.createRadialGradient(cx - hubR * 0.2, cy - hubR * 0.2, 2, cx, cy, hubR * 0.85);
      innerCap.addColorStop(0, this.isHoveringHub ? '#1d664a' : '#124a35');
      innerCap.addColorStop(1, '#061c14');
      ctx.beginPath();
      ctx.arc(cx, cy, hubR * 0.84, 0, Math.PI * 2);
      ctx.fillStyle = innerCap;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#f5d77f';
      ctx.stroke();
    } else if (wTheme.hubStyle === 'helm') {
      // Nautical Ship's Helm with 8 rotating bronze handles
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(this.angle);
      const handleLen = hubR * 1.32;
      for (let i = 0; i < 8; i++) {
        ctx.save();
        ctx.rotate((i * Math.PI) / 4);
        ctx.fillStyle = '#b38340';
        ctx.fillRect(-2.6, -handleLen, 5.2, handleLen * 0.45);
        ctx.beginPath();
        ctx.arc(0, -handleLen, 4, 0, Math.PI * 2);
        ctx.fillStyle = '#e8c487';
        ctx.fill();
        ctx.lineWidth = 0.8;
        ctx.strokeStyle = '#2b1d0d';
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();

      const hubGrad = ctx.createRadialGradient(cx - hubR * 0.2, cy - hubR * 0.2, 2, cx, cy, hubR);
      hubGrad.addColorStop(0, stops[0]);
      hubGrad.addColorStop(1, stops[1]);
      ctx.beginPath();
      ctx.arc(cx, cy, hubR, 0, Math.PI * 2);
      ctx.fillStyle = hubGrad;
      ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
      ctx.shadowBlur = 10;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = canSpin ? '#e8c487' : ringStops[0];
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, hubR * 0.78, 0, Math.PI * 2);
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = 'rgba(130, 255, 243, 0.55)';
      ctx.stroke();
    } else if (wTheme.hubStyle === 'forge') {
      // Dwarven 8-tooth forged iron gear with molten lava inner core
      const teeth = 8;
      ctx.beginPath();
      for (let i = 0; i < teeth * 2; i++) {
        const r = i % 2 === 0 ? hubR + 7 : hubR * 0.9;
        const a = (i * Math.PI) / teeth + this.angle * 0.35;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = '#241b1a';
      ctx.shadowColor = 'rgba(255, 102, 24, 0.55)';
      ctx.shadowBlur = 12;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ff7b1c';
      ctx.stroke();

      const hubGrad = ctx.createRadialGradient(cx, cy, 3, cx, cy, hubR * 0.9);
      hubGrad.addColorStop(0, stops[0]);
      hubGrad.addColorStop(1, stops[1]);
      ctx.beginPath();
      ctx.arc(cx, cy, hubR * 0.88, 0, Math.PI * 2);
      ctx.fillStyle = hubGrad;
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = '#ffc954';
      ctx.stroke();
    } else if (wTheme.hubStyle === 'badge') {
      // Scalloped Pastel Carnival Enamel Star Badge
      const scallops = 12;
      ctx.fillStyle = '#ff5c7c';
      ctx.shadowColor = 'rgba(120, 32, 62, 0.25)';
      ctx.shadowBlur = 10;
      for (let i = 0; i < scallops; i++) {
        const a = (i * Math.PI * 2) / scallops;
        ctx.beginPath();
        ctx.arc(
          cx + Math.cos(a) * (hubR * 0.74),
          cy + Math.sin(a) * (hubR * 0.74),
          hubR * 0.34,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
      ctx.shadowBlur = 0;

      const hubGrad = ctx.createRadialGradient(cx - hubR * 0.2, cy - hubR * 0.2, 2, cx, cy, hubR);
      hubGrad.addColorStop(0, stops[0]);
      hubGrad.addColorStop(1, stops[1]);
      ctx.beginPath();
      ctx.arc(cx, cy, hubR * 0.9, 0, Math.PI * 2);
      ctx.fillStyle = hubGrad;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#ffd152';
      ctx.stroke();
    } else {
      // Classic Imperial Forged Medallion
      ctx.beginPath();
      ctx.arc(cx, cy, hubR + 5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(8, 5, 3, 0.88)';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
      ctx.shadowBlur = 10;
      ctx.fill();
      ctx.shadowBlur = 0;

      const hubGrad = ctx.createRadialGradient(
        cx - hubR * 0.28,
        cy - hubR * 0.28,
        hubR * 0.1,
        cx,
        cy,
        hubR
      );
      hubGrad.addColorStop(0, stops[0]);
      hubGrad.addColorStop(1, stops[1]);
      ctx.beginPath();
      ctx.arc(cx, cy, hubR, 0, Math.PI * 2);
      ctx.fillStyle = hubGrad;
      ctx.fill();

      const hubRingGrad = ctx.createLinearGradient(cx - hubR, cy - hubR, cx + hubR, cy + hubR);
      hubRingGrad.addColorStop(0, ringStops[0]);
      hubRingGrad.addColorStop(0.5, ringStops[1] || ringStops[0]);
      hubRingGrad.addColorStop(1, ringStops[2] || ringStops[1]);
      ctx.lineWidth = Math.max(2.6, hubR * 0.11);
      ctx.strokeStyle = hubRingGrad;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, hubR * 0.78, 0, Math.PI * 2);
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(255, 232, 170, 0.35)';
      ctx.stroke();

      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        ctx.beginPath();
        ctx.arc(
          cx + Math.cos(a) * (hubR * 0.78),
          cy + Math.sin(a) * (hubR * 0.78),
          Math.max(1.4, hubR * 0.045),
          0,
          Math.PI * 2
        );
        ctx.fillStyle = canSpin ? wTheme.hubTextActive : wTheme.hubTextIdle;
        ctx.fill();
      }
    }

    // Center label
    ctx.fillStyle = canSpin ? wTheme.hubTextActive : wTheme.hubTextIdle;
    const hubFontSize = Math.max(9.5, Math.min(13.5, hubR * 0.31));
    ctx.font = `700 ${hubFontSize}px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (wTheme.hubStyle !== 'kamon' && wTheme.hubStyle !== 'badge') {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
      ctx.shadowBlur = 3;
    }
    ctx.fillText(this.isSpinning ? '•••' : 'GIRAR', cx, cy + 0.5);
    ctx.restore();
  }

  drawParticles(ctx) {
    for (const s of this.sparks) {
      const alpha = Math.max(0, 1 - s.life / s.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(s.x, s.y);
      ctx.rotate(s.rot);
      ctx.fillStyle = s.color;

      if (s.shape === 'pixel') {
        ctx.shadowColor = s.color;
        ctx.shadowBlur = 6;
        const sz = s.size * 1.45;
        ctx.fillRect(-sz / 2, -sz / 2, sz, sz);
      } else if (s.shape === 'petal') {
        ctx.beginPath();
        ctx.ellipse(0, 0, s.size, s.size * 0.56, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (s.shape === 'star') {
        ctx.shadowColor = s.color;
        ctx.shadowBlur = 6;
        traceFourPointStar(ctx, 0, 0, s.size * 1.6, s.size * 0.55);
        ctx.fill();
      } else if (s.shape === 'diamond') {
        ctx.shadowColor = s.color;
        ctx.shadowBlur = 6;
        const r = s.size * 1.3;
        ctx.beginPath();
        ctx.moveTo(0, -r);
        ctx.lineTo(r * 0.7, 0);
        ctx.lineTo(0, r);
        ctx.lineTo(-r * 0.7, 0);
        ctx.closePath();
        ctx.fill();
      } else if (s.shape === 'bubble') {
        ctx.beginPath();
        ctx.arc(0, 0, s.size * 1.15, 0, Math.PI * 2);
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(-s.size * 0.35, -s.size * 0.35, s.size * 0.28, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      } else if (s.shape === 'ember') {
        ctx.shadowColor = '#ff5b14';
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.ellipse(0, 0, s.size * 1.4, s.size * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.shadowColor = s.color;
        ctx.shadowBlur = 6;
        ctx.beginPath();
        ctx.arc(0, 0, s.size * alpha, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  drawPointer(ctx, cx, cy, outerRimR, rimThickness, wTheme) {
    const pivotY = cy - outerRimR - Math.max(3, rimThickness * 0.25);
    const pointerLen = Math.max(16, outerRimR * 0.185);
    const pointerHalfW = Math.max(8, pointerLen * 0.48);

    ctx.save();
    ctx.translate(cx, pivotY);
    ctx.rotate(this.pointerAngle);

    if (wTheme.pointerStyle === 'laser') {
      // Cyber Angular Twin-Wing Laser Chevron
      ctx.shadowColor = '#ff2e7a';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.moveTo(0, pointerLen + 3);
      ctx.lineTo(-pointerHalfW * 1.15, -2);
      ctx.lineTo(-pointerHalfW * 0.38, -6);
      ctx.lineTo(0, 4);
      ctx.lineTo(pointerHalfW * 0.38, -6);
      ctx.lineTo(pointerHalfW * 1.15, -2);
      ctx.closePath();
      const grad = ctx.createLinearGradient(0, -6, 0, pointerLen);
      grad.addColorStop(0, wTheme.pointerStops[0]);
      grad.addColorStop(0.6, wTheme.pointerStops[1]);
      grad.addColorStop(1, wTheme.pointerStops[2]);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#00f0ff';
      ctx.stroke();

      // Glowing cyan laser tip core
      ctx.beginPath();
      ctx.moveTo(0, pointerLen - 2);
      ctx.lineTo(-3.5, 6);
      ctx.lineTo(3.5, 6);
      ctx.closePath();
      ctx.fillStyle = '#00f0ff';
      ctx.fill();
    } else if (wTheme.pointerStyle === 'fan') {
      // Japanese Sensu Folded Fan Pointer
      ctx.shadowColor = 'rgba(72, 20, 25, 0.35)';
      ctx.shadowBlur = 6;
      ctx.beginPath();
      ctx.moveTo(0, pointerLen);
      ctx.arc(0, pointerLen, pointerLen * 1.05, -Math.PI * 0.72, -Math.PI * 0.28, false);
      ctx.closePath();
      const grad = ctx.createLinearGradient(0, -4, 0, pointerLen);
      grad.addColorStop(0, '#fff7eb');
      grad.addColorStop(0.55, '#f5c2cd');
      grad.addColorStop(1, '#c92a38');
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#9e1c27';
      ctx.stroke();

      // Gold fan ribs
      ctx.strokeStyle = 'rgba(217, 164, 91, 0.75)';
      ctx.lineWidth = 0.9;
      [-0.25, 0, 0.25].forEach((offset) => {
        ctx.beginPath();
        ctx.moveTo(0, pointerLen - 2);
        ctx.lineTo(Math.sin(offset) * pointerLen * 0.95, pointerLen - Math.cos(offset) * pointerLen * 0.98);
        ctx.stroke();
      });

      // Crimson lacquer pivot dot
      ctx.beginPath();
      ctx.arc(0, pointerLen - 4, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = '#fff5e6';
      ctx.fill();
    } else if (wTheme.pointerStyle === 'compass-star') {
      // Celestial 4-Point Compass Needle Pointer
      ctx.shadowColor = 'rgba(124, 196, 255, 0.6)';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.moveTo(0, pointerLen + 4);
      ctx.lineTo(-pointerHalfW * 0.72, 2);
      ctx.lineTo(0, -9);
      ctx.lineTo(pointerHalfW * 0.72, 2);
      ctx.closePath();
      const grad = ctx.createLinearGradient(-pointerHalfW, 0, pointerHalfW, pointerLen);
      grad.addColorStop(0, wTheme.pointerStops[0]);
      grad.addColorStop(0.5, wTheme.pointerStops[1]);
      grad.addColorStop(1, wTheme.pointerStops[2]);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#0b1024';
      ctx.stroke();

      // Sapphire starlight core
      traceFourPointStar(ctx, 0, 2, pointerHalfW * 0.42, pointerHalfW * 0.16);
      ctx.fillStyle = wTheme.pointerJewel;
      ctx.fill();
    } else if (wTheme.pointerStyle === 'deco-chevron') {
      // Art Deco Stepped Diamond Crown Pointer
      ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.moveTo(0, pointerLen + 2);
      ctx.lineTo(-pointerHalfW * 0.9, 6);
      ctx.lineTo(-pointerHalfW * 0.9, -2);
      ctx.lineTo(-pointerHalfW * 0.42, -7);
      ctx.lineTo(pointerHalfW * 0.42, -7);
      ctx.lineTo(pointerHalfW * 0.9, -2);
      ctx.lineTo(pointerHalfW * 0.9, 6);
      ctx.closePath();
      const grad = ctx.createLinearGradient(-pointerHalfW, 0, pointerHalfW, pointerLen);
      grad.addColorStop(0, wTheme.pointerStops[0]);
      grad.addColorStop(0.5, wTheme.pointerStops[1]);
      grad.addColorStop(1, wTheme.pointerStops[2]);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = '#071c15';
      ctx.stroke();

      // Faceted emerald center diamond
      ctx.beginPath();
      ctx.moveTo(0, 8);
      ctx.lineTo(-4.5, 2);
      ctx.lineTo(0, -4);
      ctx.lineTo(4.5, 2);
      ctx.closePath();
      ctx.fillStyle = wTheme.pointerJewel;
      ctx.fill();
    } else if (wTheme.pointerStyle === 'trident') {
      // Abyssal Bronze & Aquamarine Trident Pointer
      ctx.shadowColor = 'rgba(46, 230, 214, 0.55)';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.moveTo(0, pointerLen + 4);
      ctx.lineTo(-pointerHalfW * 0.42, 6);
      ctx.lineTo(-pointerHalfW * 1.05, 10);
      ctx.lineTo(-pointerHalfW * 0.72, -5);
      ctx.lineTo(0, -1);
      ctx.lineTo(pointerHalfW * 0.72, -5);
      ctx.lineTo(pointerHalfW * 1.05, 10);
      ctx.lineTo(pointerHalfW * 0.42, 6);
      ctx.closePath();
      const grad = ctx.createLinearGradient(0, -6, 0, pointerLen + 4);
      grad.addColorStop(0, wTheme.pointerStops[0]);
      grad.addColorStop(0.55, wTheme.pointerStops[1]);
      grad.addColorStop(1, wTheme.pointerStops[2]);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#c9934b';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 4, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = wTheme.pointerJewel;
      ctx.fill();
    } else if (wTheme.pointerStyle === 'blade') {
      // Jagged Obsidian & Molten Lava Forge Dagger Pointer
      ctx.shadowColor = 'rgba(255, 102, 24, 0.75)';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.moveTo(0, pointerLen + 5);
      ctx.lineTo(-pointerHalfW * 0.68, 8);
      ctx.lineTo(-pointerHalfW * 0.95, 1);
      ctx.lineTo(-pointerHalfW * 0.35, -7);
      ctx.lineTo(pointerHalfW * 0.35, -7);
      ctx.lineTo(pointerHalfW * 0.95, 1);
      ctx.lineTo(pointerHalfW * 0.68, 8);
      ctx.closePath();
      const grad = ctx.createLinearGradient(0, -7, 0, pointerLen + 5);
      grad.addColorStop(0, wTheme.pointerStops[0]);
      grad.addColorStop(0.5, wTheme.pointerStops[1]);
      grad.addColorStop(1, wTheme.pointerStops[2]);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = '#1c0c09';
      ctx.stroke();

      // White-hot magma vein down the center
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, pointerLen);
      ctx.lineWidth = 2;
      ctx.strokeStyle = wTheme.pointerJewel;
      ctx.stroke();
    } else if (wTheme.pointerStyle === 'ribbon') {
      // Playful Rounded Candy Carnival Drop-Pin Pointer
      ctx.shadowColor = 'rgba(130, 32, 62, 0.28)';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.moveTo(0, pointerLen + 2);
      ctx.quadraticCurveTo(-pointerHalfW * 1.1, 6, -pointerHalfW * 0.85, -1);
      ctx.arc(0, -1, pointerHalfW * 0.85, Math.PI, 0, false);
      ctx.quadraticCurveTo(pointerHalfW * 1.1, 6, 0, pointerLen + 2);
      ctx.closePath();
      const grad = ctx.createLinearGradient(0, -8, 0, pointerLen);
      grad.addColorStop(0, wTheme.pointerStops[0]);
      grad.addColorStop(0.6, wTheme.pointerStops[1]);
      grad.addColorStop(1, wTheme.pointerStops[2]);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();

      // Sunny yellow star gem
      traceFourPointStar(ctx, 0, 1, pointerHalfW * 0.45, pointerHalfW * 0.22);
      ctx.fillStyle = wTheme.pointerJewel;
      ctx.fill();
    } else {
      // Classic Imperial Forged Spearhead
      ctx.save();
      ctx.translate(0, 3);
      ctx.beginPath();
      ctx.moveTo(0, pointerLen);
      ctx.lineTo(-pointerHalfW, 2);
      ctx.arc(0, 2, pointerHalfW, Math.PI, 0, false);
      ctx.closePath();
      ctx.fillStyle = 'rgba(4, 2, 1, 0.68)';
      ctx.fill();
      ctx.restore();

      const ptrGrad = ctx.createLinearGradient(-pointerHalfW, 0, pointerHalfW, pointerLen);
      ptrGrad.addColorStop(0, wTheme.pointerStops[0]);
      ptrGrad.addColorStop(0.48, wTheme.pointerStops[1]);
      ptrGrad.addColorStop(1, wTheme.pointerStops[2]);

      ctx.beginPath();
      ctx.moveTo(0, pointerLen);
      ctx.lineTo(-pointerHalfW, 2);
      ctx.arc(0, 2, pointerHalfW, Math.PI, 0, false);
      ctx.closePath();
      ctx.fillStyle = ptrGrad;
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = '#140c06';
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, 4);
      ctx.lineTo(0, pointerLen - 2);
      ctx.lineWidth = 1.1;
      ctx.strokeStyle = 'rgba(255, 250, 224, 0.65)';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 2, Math.max(4, pointerHalfW * 0.36), 0, Math.PI * 2);
      ctx.fillStyle = '#1c1108';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, 2, Math.max(2.2, pointerHalfW * 0.2), 0, Math.PI * 2);
      ctx.fillStyle = wTheme.pointerJewel;
      ctx.shadowColor = wTheme.pointerJewel;
      ctx.shadowBlur = 6;
      ctx.fill();
    }

    ctx.restore();
  }

  destroy() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointerup', this.handlePointerUp);
    this.canvas.removeEventListener('click', this.handleClick);
  }
}
