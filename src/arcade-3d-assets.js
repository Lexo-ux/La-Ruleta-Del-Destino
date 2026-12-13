import * as THREE from 'three';
import { formatProbability } from './utils/wheel-math.js';
import { computeScreenReelWindow } from './utils/arcade-3d-logic.js';

/**
 * Curated dark obsidian-graphite & electric ice-cyan holographic card palettes
 * styled after Tron: Legacy / Iron Man Stark HUD interfaces (zero flat plastic).
 */
const GRAPHITE_HOLO_PALETTES = [
  { inner: '#081526', mid: '#0d2642', outer: '#050a14', accent: '#00f0ff', text: '#eefaff' },
  { inner: '#0c1428', mid: '#142347', outer: '#050914', accent: '#38bdf8', text: '#f0f8ff' },
  { inner: '#071a24', mid: '#0c3040', outer: '#040c12', accent: '#22d3ee', text: '#ecfeff' },
  { inner: '#11142b', mid: '#1d224d', outer: '#060816', accent: '#818cf8', text: '#eef2ff' },
  { inner: '#071d1f', mid: '#0e363a', outer: '#040d0f', accent: '#2dd4bf', text: '#f0fdfa' },
  { inner: '#0b1829', mid: '#132c4a', outer: '#050b15', accent: '#60a5fa', text: '#eff6ff' },
  { inner: '#15122b', mid: '#261e4f', outer: '#080716', accent: '#a78bfa', text: '#f5f3ff' },
  { inner: '#081929', mid: '#0e2e4a', outer: '#040b14', accent: '#67e8f9', text: '#ecfeff' },
  { inner: '#191124', mid: '#2d1c42', outer: '#090612', accent: '#38e8ff', text: '#f0fbff' },
  { inner: '#091824', mid: '#122c40', outer: '#040b12', accent: '#7dd3fc', text: '#f0f9ff' },
];

const DISPLAY_FONT = '"Orbitron", "Rajdhani", sans-serif';
const UI_FONT = '"Rajdhani", "Orbitron", sans-serif';

export function getCobaltSliceStyle(index, total) {
  const len = GRAPHITE_HOLO_PALETTES.length;
  if (total > 2 && index === total - 1 && index % len === 0) {
    return GRAPHITE_HOLO_PALETTES[4 % len];
  }
  return GRAPHITE_HOLO_PALETTES[index % len];
}

/**
 * Fine brushed dark-graphite / machined titanium bump map for realistic
 * metallic PBR highlights under RoomEnvironment.
 */
export function createCobaltAnodizedBumpTexture(maxAnisotropy) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    const streak = Math.sin(y * 1.35) * 9 + ((y * 23) % 11) - 5;
    const v = Math.max(96, Math.min(160, Math.round(128 + streak)));
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(0, y, size, 1);
  }

  // Subtle machined micro-grooves
  ctx.fillStyle = 'rgba(70, 70, 70, 0.25)';
  for (let y = 0; y < size; y += 16) {
    ctx.fillRect(0, y, size, 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 3);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Soft radial optical glow sprite texture (realistic subtle cyan neon bloom halo
 * that complements UnrealBloomPass and keeps software WebGL equally luminous).
 */
export function createSoftGlowTexture(coreRgba, midRgba, edgeRgba = 'rgba(0, 0, 0, 0)') {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;
  const grad = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
  grad.addColorStop(0, coreRgba);
  grad.addColorStop(0.28, midRgba);
  grad.addColorStop(0.68, 'rgba(0, 180, 255, 0.06)');
  grad.addColorStop(1, edgeRgba);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Tiny crisp luminous circular micro-particle texture for THREE.Points
 * (replaces all boxy/square confetti octahedrons).
 */
export function createMicroDotTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size / 2;
  const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.22, 'rgba(180, 252, 255, 0.92)');
  grad.addColorStop(0.5, 'rgba(0, 224, 255, 0.34)');
  grad.addColorStop(1, 'rgba(0, 180, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createContactShadowTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 18, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(2, 4, 9, 0.96)');
  grad.addColorStop(0.62, 'rgba(3, 6, 14, 0.72)');
  grad.addColorStop(0.84, 'rgba(4, 7, 15, 0.28)');
  grad.addColorStop(1, 'rgba(4, 7, 15, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

function drawSubtleChevrons(ctx, cx, cy, size, dir = 1) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(dir, 1);

  for (let i = 0; i < 3; i++) {
    const ox = (i - 1) * size * 0.68;
    ctx.beginPath();
    ctx.moveTo(ox - size * 0.24, -size * 0.44);
    ctx.lineTo(ox + size * 0.22, 0);
    ctx.lineTo(ox - size * 0.24, size * 0.44);
    ctx.strokeStyle =
      i === 2
        ? 'rgba(140, 250, 255, 0.85)'
        : i === 1
          ? 'rgba(0, 224, 255, 0.56)'
          : 'rgba(0, 162, 232, 0.3)';
    ctx.lineWidth = Math.max(2.2, size * 0.14);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * High-resolution 2048×1024 dark graphite & brushed-titanium curved chamber bulkhead wall.
 * Zero saturated cobalt washout and ZERO orange warning triangles (!).
 * Inspired by Tron: Legacy & Stark Industries holographic control rooms.
 */
export function createBridgeWallTexture(maxAnisotropy) {
  const w = 2048;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // 1. Deep obsidian-graphite chamber gradient (#04070f -> #0d1322)
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#03050c');
  bg.addColorStop(0.45, '#060a14');
  bg.addColorStop(0.82, '#0a101e');
  bg.addColorStop(1, '#0d1322');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle horizontal brushed-steel micro-texture across the dark chamber wall
  ctx.fillStyle = 'rgba(180, 215, 255, 0.016)';
  for (let y = 0; y < h; y += 3) {
    if ((y * 7) % 5 === 0) {
      ctx.fillRect(0, y, w, 1);
    }
  }

  // Subtle cool-cyan atmospheric rim wash behind the panoramic screen
  const centerWash = ctx.createRadialGradient(w * 0.5, h * 0.36, 80, w * 0.5, h * 0.42, 760);
  centerWash.addColorStop(0, 'rgba(0, 196, 255, 0.12)');
  centerWash.addColorStop(0.55, 'rgba(13, 30, 56, 0.08)');
  centerWash.addColorStop(1, 'rgba(4, 7, 15, 0)');
  ctx.fillStyle = centerWash;
  ctx.fillRect(0, 0, w, h);

  // 2. Sculpted machined brushed-graphite bulkhead armor ribs
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(w, 0);
  ctx.lineTo(w, h * 0.8);
  ctx.lineTo(w * 0.88, h * 0.72);
  ctx.lineTo(w * 0.74, h * 0.72);
  ctx.quadraticCurveTo(w * 0.5, h * 0.65, w * 0.26, h * 0.72);
  ctx.lineTo(w * 0.12, h * 0.72);
  ctx.lineTo(0, h * 0.8);
  ctx.closePath();

  const armorGrad = ctx.createLinearGradient(0, 0, 0, h * 0.82);
  armorGrad.addColorStop(0, '#070b15');
  armorGrad.addColorStop(0.5, '#0b1120');
  armorGrad.addColorStop(1, '#10182b');
  ctx.fillStyle = armorGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(0, 224, 255, 0.28)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  // Architectural vertical titanium bulkhead seams & etched micro-conduits on side wings
  ctx.save();
  for (const side of [-1, 1]) {
    const xBase = side < 0 ? w * 0.035 : w * 0.965;
    const xMid = side < 0 ? w * 0.085 : w * 0.915;
    const xIn = side < 0 ? w * 0.122 : w * 0.878;

    // Machined panel seam
    ctx.strokeStyle = 'rgba(120, 175, 225, 0.1)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(xMid, 0);
    ctx.lineTo(xMid, h * 0.76);
    ctx.stroke();

    // Precision cyan circuit trace
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.24)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(xBase, h * 0.17);
    ctx.lineTo(xIn, h * 0.21);
    ctx.lineTo(xIn, h * 0.57);
    ctx.lineTo(xBase, h * 0.63);
    ctx.stroke();

    // Crisp recessed linear status LED micro-bars (no orange warning icons!)
    for (let k = 0; k < 5; k++) {
      ctx.fillStyle = k === 2 ? 'rgba(140, 252, 255, 0.85)' : 'rgba(0, 224, 255, 0.42)';
      ctx.fillRect(xIn - (side < 0 ? 18 : 2), h * (0.25 + k * 0.068), 20, 3);
    }
  }
  ctx.restore();

  // 3. Central panoramic chamfered display housing recess (dark smoked graphite bezel)
  const sx = w * 0.135;
  const sy = h * 0.06;
  const sw = w * 0.73;
  const sh = h * 0.585;
  const cut = 54;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(sx + cut, sy);
  ctx.lineTo(sx + sw - cut, sy);
  ctx.lineTo(sx + sw, sy + cut);
  ctx.lineTo(sx + sw, sy + sh - cut);
  ctx.lineTo(sx + sw - cut * 1.35, sy + sh);
  ctx.quadraticCurveTo(w * 0.5, sy + sh - 46, sx + cut * 1.35, sy + sh);
  ctx.lineTo(sx, sy + sh - cut);
  ctx.lineTo(sx, sy + cut);
  ctx.closePath();

  const screenGrad = ctx.createLinearGradient(0, sy, 0, sy + sh);
  screenGrad.addColorStop(0, '#03060e');
  screenGrad.addColorStop(0.5, '#050a16');
  screenGrad.addColorStop(1, '#070e1e');
  ctx.fillStyle = screenGrad;
  ctx.fill();

  ctx.strokeStyle = 'rgba(0, 240, 255, 0.52)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.restore();

  // 4. Lower machined bulkhead contour lines & crisp Tron horizon light rail
  ctx.save();
  ctx.strokeStyle = 'rgba(0, 212, 255, 0.22)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(w * 0.21, h * 0.725);
  ctx.lineTo(w * 0.25, h * 0.795);
  ctx.lineTo(w * 0.41, h * 0.76);
  ctx.lineTo(w * 0.59, h * 0.76);
  ctx.lineTo(w * 0.75, h * 0.795);
  ctx.lineTo(w * 0.79, h * 0.725);
  ctx.stroke();

  // Razor-thin glowing cyan horizon trace near floor junction
  const rimGrad = ctx.createLinearGradient(0, h * 0.88, w, h * 0.88);
  rimGrad.addColorStop(0, 'rgba(0, 140, 220, 0.12)');
  rimGrad.addColorStop(0.24, 'rgba(0, 212, 255, 0.56)');
  rimGrad.addColorStop(0.5, 'rgba(148, 252, 255, 0.92)');
  rimGrad.addColorStop(0.76, 'rgba(0, 212, 255, 0.56)');
  rimGrad.addColorStop(1, 'rgba(0, 140, 220, 0.12)');
  ctx.strokeStyle = rimGrad;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.96);
  ctx.quadraticCurveTo(w * 0.5, h * 0.82, w, h * 0.96);
  ctx.stroke();
  ctx.restore();

  // 5. Sleek Cyan Chamfered Telemetry Tags & Machined Top Corner Accents (Tron / Stark HUD style)
  ctx.save();
  ctx.fillStyle = 'rgba(0, 232, 255, 0.85)';
  ctx.beginPath();
  ctx.moveTo(w * 0.148, 0);
  ctx.lineTo(w * 0.156, 0);
  ctx.lineTo(w * 0.132, 54);
  ctx.lineTo(w * 0.124, 54);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(w * 0.852, 0);
  ctx.lineTo(w * 0.844, 0);
  ctx.lineTo(w * 0.868, 54);
  ctx.lineTo(w * 0.876, 54);
  ctx.closePath();
  ctx.fill();

  const drawHudTag = (tx, ty, tilt, code) => {
    ctx.save();
    ctx.translate(tx, ty);
    ctx.rotate(tilt);
    drawChamferedRect(ctx, -84, -15, 168, 30, 8);
    ctx.fillStyle = 'rgba(10, 18, 34, 0.82)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(0, 232, 255, 0.55)';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = 'rgba(168, 245, 255, 0.88)';
    ctx.font = `700 13px ${DISPLAY_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(code, 0, 1);
    ctx.restore();
  };
  drawHudTag(w * 0.19, h * 0.675, -0.08, 'SYS.LINK // 01');
  drawHudTag(w * 0.81, h * 0.675, 0.08, 'CORE.SYNC // OK');

  // Subtle thin lower-side metallic cyan edge strips
  ctx.strokeStyle = 'rgba(0, 224, 255, 0.42)';
  ctx.lineWidth = 2;
  ctx.fillStyle = 'rgba(0, 212, 255, 0.06)';
  ctx.beginPath();
  ctx.moveTo(w * 0.02, h * 0.88);
  ctx.lineTo(w * 0.14, h * 0.82);
  ctx.lineTo(w * 0.16, h * 0.845);
  ctx.lineTo(w * 0.032, h * 0.908);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(w * 0.98, h * 0.88);
  ctx.lineTo(w * 0.86, h * 0.82);
  ctx.lineTo(w * 0.84, h * 0.845);
  ctx.lineTo(w * 0.968, h * 0.908);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // 6. Clean subtle cyan directional chevrons (ZERO orange warning triangles!)
  drawSubtleChevrons(ctx, w * 0.068, h * 0.30, 26, 1);
  drawSubtleChevrons(ctx, w * 0.932, h * 0.30, 26, -1);
  drawSubtleChevrons(ctx, w * 0.462, h * 0.706, 20, 1);
  drawSubtleChevrons(ctx, w * 0.538, h * 0.706, 20, -1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates paired PBR textures (diffuse map, roughness map, subtle emissive map)
 * for a dark graphite obsidian floor with a very subtle reflective hexagonal grid.
 */
export function createHexMetalFloorTextures(maxAnisotropy) {
  const size = 1024;
  const cx = size / 2;
  const cy = size / 2;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');

  const emissiveCanvas = document.createElement('canvas');
  emissiveCanvas.width = size;
  emissiveCanvas.height = size;
  const eCtx = emissiveCanvas.getContext('2d');

  // 1. Deep obsidian-graphite floor base (#04070f -> #070c18) for true Tron high contrast
  const bg = cCtx.createRadialGradient(cx, cy, 70, cx, cy, size * 0.52);
  bg.addColorStop(0, '#02040a');
  bg.addColorStop(0.32, '#04070f');
  bg.addColorStop(0.68, '#060a15');
  bg.addColorStop(1, '#02040a');
  cCtx.fillStyle = bg;
  cCtx.fillRect(0, 0, size, size);

  // Smooth glossy dark obsidian hex tiles (low roughness ~0.18 = rgb 46)
  rCtx.fillStyle = 'rgb(46, 46, 46)';
  rCtx.fillRect(0, 0, size, size);

  // Black base for subtle emissive hex grid
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  // 2. Precision hexagonal grid across the circular bay floor
  const hexR = 30;
  const hexW = Math.sqrt(3) * hexR;
  const hexH = 1.5 * hexR;

  const traceHex = (ctx, hx, hy, r) => {
    ctx.beginPath();
    for (let s = 0; s < 6; s++) {
      const a = (Math.PI / 3) * s - Math.PI / 6;
      const px = hx + Math.cos(a) * r;
      const py = hy + Math.sin(a) * r;
      if (s === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };

  for (let row = -1; row <= Math.ceil(size / hexH) + 1; row++) {
    for (let col = -1; col <= Math.ceil(size / hexW) + 1; col++) {
      const hx = col * hexW + (row % 2 === 0 ? 0 : hexW * 0.5);
      const hy = row * hexH;
      const dist = Math.hypot(hx - cx, hy - cy);
      if (dist > size * 0.52) continue;

      const radialFade = Math.max(0, 1 - Math.abs(dist - 240) / 280);
      const tileTone = ((row * 17 + col * 31) & 7) * 0.004;

      // Subtle dark-graphite metallic hex facet variation
      traceHex(cCtx, hx, hy, hexR - 1.2);
      cCtx.fillStyle = `rgba(12, 20, 36, ${(0.12 + tileTone).toFixed(3)})`;
      cCtx.fill();
      cCtx.strokeStyle = `rgba(16, 48, 76, ${(0.16 + radialFade * 0.18).toFixed(3)})`;
      cCtx.lineWidth = 1.1;
      cCtx.stroke();

      // Slightly rougher micro-grooves between glossy reflective hex tiles
      traceHex(rCtx, hx, hy, hexR - 0.5);
      rCtx.strokeStyle = 'rgb(184, 184, 184)';
      rCtx.lineWidth = 2.0;
      rCtx.stroke();

      // Very subtle emissive cyan micro-trace fading smoothly away from the podium
      if (radialFade > 0.04 && dist > 110) {
        traceHex(eCtx, hx, hy, hexR - 0.8);
        eCtx.strokeStyle = `rgba(0, 224, 255, ${(0.035 + radialFade * 0.18).toFixed(3)})`;
        eCtx.lineWidth = 1.05;
        eCtx.stroke();
      }
    }
  }

  // 3. Crisp recessed concentric azimuth ring & micro-ticks around the podium bay
  cCtx.save();
  eCtx.save();
  for (const rFrac of [0.278, 0.365]) {
    cCtx.strokeStyle = 'rgba(0, 212, 255, 0.18)';
    cCtx.lineWidth = 1.5;
    cCtx.beginPath();
    cCtx.arc(cx, cy, size * rFrac, 0, Math.PI * 2);
    cCtx.stroke();

    eCtx.strokeStyle = rFrac < 0.3 ? 'rgba(0, 232, 255, 0.24)' : 'rgba(0, 185, 255, 0.11)';
    eCtx.lineWidth = 1.4;
    eCtx.beginPath();
    eCtx.arc(cx, cy, size * rFrac, 0, Math.PI * 2);
    eCtx.stroke();
  }

  for (let t = 0; t < 72; t++) {
    const a = (t / 72) * Math.PI * 2;
    const major = t % 6 === 0;
    const rA = size * (major ? 0.285 : 0.292);
    const rB = size * 0.304;
    eCtx.strokeStyle = major ? 'rgba(80, 240, 255, 0.28)' : 'rgba(0, 185, 255, 0.1)';
    eCtx.lineWidth = major ? 1.8 : 1.0;
    eCtx.beginPath();
    eCtx.moveTo(cx + Math.cos(a) * rA, cy + Math.sin(a) * rA);
    eCtx.lineTo(cx + Math.cos(a) * rB, cy + Math.sin(a) * rB);
    eCtx.stroke();
  }
  cCtx.restore();
  eCtx.restore();

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.anisotropy = maxAnisotropy;

  const emissiveMap = new THREE.CanvasTexture(emissiveCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.anisotropy = maxAnisotropy;

  return { map, roughnessMap, emissiveMap };
}

/**
 * High-contrast Stark Arc-Reactor / Tron central emitter core face ("GIRAR · NÚCLEO")
 * crafted in dark machined graphite titanium with crisp concentric glowing cyan rings.
 */
export function createCobaltCoreHubTexture(maxAnisotropy) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;

  // Deep obsidian graphite emitter well
  const bg = ctx.createRadialGradient(cx, cy, 18, cx, cy, 252);
  bg.addColorStop(0, '#0a1c33');
  bg.addColorStop(0.55, '#070e1c');
  bg.addColorStop(0.86, '#050914');
  bg.addColorStop(1, '#03050c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Outer precision glowing cyan energy ring
  ctx.save();
  ctx.strokeStyle = '#9cfaff';
  ctx.shadowColor = '#00f0ff';
  ctx.shadowBlur = 22;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(cx, cy, 224, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Segmented arc-reactor precision ring
  ctx.save();
  ctx.strokeStyle = 'rgba(0, 229, 255, 0.56)';
  ctx.lineWidth = 3;
  ctx.setLineDash([18, 12]);
  ctx.beginPath();
  ctx.arc(cx, cy, 202, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // 24 razor-thin radial recessed LED ticks around the core iris
  ctx.save();
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const major = i % 3 === 0;
    const r0 = major ? 162 : 168;
    const r1 = 188;
    ctx.strokeStyle = major ? '#e8ffff' : 'rgba(0, 232, 255, 0.85)';
    ctx.lineWidth = major ? 5 : 3;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();
  }
  ctx.restore();

  // Luminous plasma core lens with dark machined contrast bezel
  const innerDisc = ctx.createRadialGradient(cx, cy - 10, 8, cx, cy, 140);
  innerDisc.addColorStop(0, '#ffffff');
  innerDisc.addColorStop(0.45, '#b8fcff');
  innerDisc.addColorStop(0.82, '#18e0ff');
  innerDisc.addColorStop(1, '#04568a');
  ctx.fillStyle = innerDisc;
  ctx.beginPath();
  ctx.arc(cx, cy, 138, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#e0ffff';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, 138, 0, Math.PI * 2);
  ctx.stroke();

  // Ultra-crisp Orbitron "GIRAR" + Rajdhani "◈ NÚCLEO" core stamp
  ctx.save();
  ctx.fillStyle = '#040914';
  ctx.font = `900 48px ${DISPLAY_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('GIRAR', cx, cy - 10);

  ctx.fillStyle = 'rgba(4, 16, 36, 0.86)';
  ctx.font = `700 22px ${UI_FONT}`;
  ctx.fillText('◈ NÚCLEO', cx, cy + 40);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Precision-machined multi-tier brushed graphite metallic podium LatheGeometry
 * with recessed circular channels housing the thin flush-mounted LED segments.
 */
export function buildCobaltPodiumLatheGeometry() {
  const pts = [
    new THREE.Vector2(3.38, 0.0),   // Wide beveled floor flange
    new THREE.Vector2(3.34, 0.09),  // Lower metallic skirt
    new THREE.Vector2(3.22, 0.19),  // Outer machined chamfer
    new THREE.Vector2(3.08, 0.25),  // Outer LED channel outer lip
    new THREE.Vector2(3.04, 0.22),  // Recessed outer LED groove floor
    new THREE.Vector2(2.82, 0.27),  // Recessed outer LED groove inner wall
    new THREE.Vector2(2.74, 0.34),  // Outer LED channel inner ridge
    new THREE.Vector2(2.54, 0.38),  // Outer machined deck crown
    new THREE.Vector2(2.44, 0.24),  // Deep brushed-metal moat wall
    new THREE.Vector2(2.12, 0.24),  // Dark graphite moat channel
    new THREE.Vector2(2.00, 0.39),  // Inner podium bevel rise
    new THREE.Vector2(1.90, 0.43),  // Inner LED channel outer lip
    new THREE.Vector2(1.86, 0.405), // Recessed inner LED groove
    new THREE.Vector2(1.68, 0.445), // Recessed inner LED groove inner wall
    new THREE.Vector2(1.56, 0.51),  // Inner core collar bevel
    new THREE.Vector2(1.42, 0.54),  // Core retaining collar lip
    new THREE.Vector2(1.32, 0.44),  // Recessed core emitter well
    new THREE.Vector2(0.0, 0.44),   // Solid center emitter bed
  ];
  const geo = new THREE.LatheGeometry(pts, 72);
  geo.rotateX(Math.PI / 2); // Align local +Z upward out of podium face
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sleek angled futuristic projector clamp / emitter pylon mounted around the podium core.
 */
export function buildProjectorPylonGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(-0.16, 0);
  shape.lineTo(0.16, 0);
  shape.lineTo(0.11, 0.28);
  shape.lineTo(0.045, 0.42);
  shape.lineTo(-0.045, 0.42);
  shape.lineTo(-0.11, 0.28);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.022,
    bevelSize: 0.018,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.07);
  return geo;
}

function fitBoxLabel(ctx, text, maxWidth, baseFontSize, minFontSize, fontFamily, allowTwoLines = true) {
  let fontSize = baseFontSize;
  ctx.font = `800 ${fontSize}px ${fontFamily}`;
  if (ctx.measureText(text).width <= maxWidth) {
    return { lines: [text], fontSize };
  }

  while (ctx.measureText(text).width > maxWidth && fontSize > minFontSize) {
    fontSize -= 2;
    ctx.font = `800 ${fontSize}px ${fontFamily}`;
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
      let twoFont = Math.min(baseFontSize * 0.84, Math.max(minFontSize, fontSize + 4));
      ctx.font = `800 ${twoFont}px ${fontFamily}`;
      while (
        (ctx.measureText(bestSplit[0]).width > maxWidth ||
          ctx.measureText(bestSplit[1]).width > maxWidth) &&
        twoFont > minFontSize
      ) {
        twoFont -= 2;
        ctx.font = `800 ${twoFont}px ${fontFamily}`;
      }
      const clampLine = (line) => {
        let t = line;
        while (t.length > 1 && ctx.measureText(`${t}…`).width > maxWidth) {
          t = t.slice(0, -1);
        }
        return ctx.measureText(line).width <= maxWidth ? line : `${t}…`;
      };
      return { lines: [clampLine(bestSplit[0]), clampLine(bestSplit[1])], fontSize: twoFont };
    }
  }

  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return { lines: [`${trimmed}…`], fontSize };
}

function drawChamferedRect(ctx, x, y, w, h, cut) {
  const c = Math.min(cut, w * 0.35, h * 0.35);
  ctx.beginPath();
  ctx.moveTo(x + c, y);
  ctx.lineTo(x + w - c, y);
  ctx.lineTo(x + w, y + c);
  ctx.lineTo(x + w, y + h - c);
  ctx.lineTo(x + w - c, y + h);
  ctx.lineTo(x + c, y + h);
  ctx.lineTo(x, y + h - c);
  ctx.lineTo(x, y + c);
  ctx.closePath();
}

/**
 * Renders the LIVE Panoramic Curved Command Screen Roulette (1536×512).
 * Driven 1:1 by wheelAngle via computeScreenReelWindow so the option centered
 * under the central laser reticle ALWAYS matches getWeightedWinnerIndex!
 * Styled in dark obsidian-graphite glass + razor-sharp electric cyan Tron/Stark HUD.
 */
export function renderPanoramicScreenRoulette({
  ctx,
  width,
  height,
  layout,
  wheelAngle,
  spinSpeedRatio = 0,
  chargeLevel = 0,
  isCharging = false,
  isSpinning = false,
  pointerKick = 0,
  winnerHighlightIndex = -1,
  activeWinner = null,
  timeSec = 0,
}) {
  const count = layout.length;
  const W = 1536;
  const H = 512;

  ctx.save();
  ctx.clearRect(0, 0, width, height);
  ctx.scale(width / W, height / H);

  // 1. Deep obsidian-graphite holographic visor backdrop
  const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
  bgGrad.addColorStop(0, '#04070f');
  bgGrad.addColorStop(0.5, '#09101f');
  bgGrad.addColorStop(1, '#04070f');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // Fine precision Stark HUD cross-matrix
  const stepX = 64;
  const stepY = 56;
  ctx.beginPath();
  for (let gx = 32; gx < W; gx += stepX) {
    for (let gy = 28; gy < H; gy += stepY) {
      const arm = (gx / stepX) % 2 === 0 ? 5 : 3;
      ctx.moveTo(gx - arm, gy);
      ctx.lineTo(gx + arm, gy);
      ctx.moveTo(gx, gy - arm);
      ctx.lineTo(gx, gy + arm);
    }
  }
  ctx.strokeStyle = 'rgba(0, 224, 255, 0.14)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // 2. Top Futuristic Telemetry Header Strip
  const headerH = 74;
  ctx.fillStyle = 'rgba(4, 7, 15, 0.84)';
  ctx.fillRect(0, 0, W, headerH);
  ctx.strokeStyle = isCharging ? 'rgba(140, 252, 255, 0.85)' : 'rgba(0, 229, 255, 0.42)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(24, headerH);
  ctx.lineTo(W - 24, headerH);
  ctx.stroke();

  // Left header info
  ctx.fillStyle = '#6ef7ff';
  ctx.font = `700 17px ${DISPLAY_FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`◈ RULETA.HOLO // ${String(count).padStart(2, '0')} NODOS`, 42, 37);

  // Center live status badge
  const statusText = isCharging
    ? `⚡ CARGA ENERGÍA · ${Math.round(chargeLevel * 100)}%`
    : isSpinning
      ? '⟳ ESCANEANDO OBJETIVO...'
      : activeWinner
        ? '◈ HOLOGRAMA DEL NÚCLEO ACTIVO'
        : '◈ INTERFAZ RULETA · EN LÍNEA';
  const statusColor = isCharging ? '#e0ffff' : isSpinning ? '#00f0ff' : activeWinner ? '#5eead4' : '#38bdf8';
  ctx.save();
  drawChamferedRect(ctx, W * 0.5 - 244, 14, 488, 44, 12);
  ctx.fillStyle = isCharging ? 'rgba(0, 229, 255, 0.2)' : 'rgba(13, 19, 34, 0.88)';
  ctx.fill();
  ctx.strokeStyle = statusColor;
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.fillStyle = '#eefaff';
  ctx.font = `700 17px ${DISPLAY_FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText(statusText, W * 0.5, 37);
  ctx.restore();

  // Right RPM telemetry & crisp signal bars
  const rpm = Math.round(spinSpeedRatio * 480 + (isCharging ? chargeLevel * 220 : 0));
  ctx.fillStyle = '#9be8ff';
  ctx.font = `700 16px ${DISPLAY_FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText(`VEL ${String(rpm).padStart(3, '0')} RPM`, W - 138, 37);
  for (let b = 0; b < 8; b++) {
    const activeBars = isSpinning
      ? Math.max(2, Math.round(spinSpeedRatio * 8))
      : isCharging
        ? Math.max(1, Math.round(chargeLevel * 8))
        : 3 + ((Math.floor(timeSec * 4 + b) % 3) === 0 ? 1 : 0);
    const bh = 10 + b * 3.2;
    ctx.fillStyle = b < activeBars ? (b >= 6 ? '#e0ffff' : '#00e5ff') : 'rgba(56, 120, 168, 0.22)';
    ctx.fillRect(W - 122 + b * 11, 52 - bh, 7, bh);
  }

  // 3. Main Horizontal Scrolling Holographic Roulette Track
  const trackY = 98;
  const trackH = 300;
  const trackMidY = trackY + trackH * 0.5;
  const trackPadX = 34;
  const trackW = W - trackPadX * 2;

  ctx.fillStyle = 'rgba(4, 7, 15, 0.72)';
  ctx.fillRect(trackPadX, trackY, trackW, trackH);

  ctx.strokeStyle = isCharging ? 'rgba(160, 252, 255, 0.78)' : 'rgba(0, 229, 255, 0.42)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(trackPadX, trackY);
  ctx.lineTo(trackPadX + trackW, trackY);
  ctx.moveTo(trackPadX, trackY + trackH);
  ctx.lineTo(trackPadX + trackW, trackY + trackH);
  ctx.stroke();

  let activeSlice = null;

  if (count === 0) {
    ctx.fillStyle = '#8ef8ff';
    ctx.font = `700 30px ${DISPLAY_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Agrega al menos 2 opciones para activar la ruleta', W * 0.5, trackMidY);
  } else {
    ctx.save();
    ctx.beginPath();
    ctx.rect(trackPadX, trackY + 2, trackW, trackH - 4);
    ctx.clip();

    const visibleSpan = count <= 3 ? Math.PI * 1.45 : count <= 8 ? Math.PI * 1.18 : Math.PI * 0.82;
    const reel = computeScreenReelWindow(layout, wheelAngle, visibleSpan);
    activeSlice = layout[reel.activeIndex] || null;

    const cardGap = 12;
    const cardPadY = 20;
    const cardH = trackH - cardPadY * 2;
    const cardY = trackY + cardPadY;

    for (const item of reel.visibleItems) {
      const x0 = trackPadX + (item.startNorm + 0.5) * trackW;
      const x1 = trackPadX + (item.endNorm + 0.5) * trackW;
      const rawW = x1 - x0;
      const cx = (x0 + x1) * 0.5;
      const drawX = x0 + cardGap * 0.5;
      const drawW = Math.max(18, rawW - cardGap);

      const st = getCobaltSliceStyle(item.index, count);
      const isWinnerCard = winnerHighlightIndex === item.index && !isSpinning;
      const isCenterCard = item.isCenter;

      ctx.save();
      drawChamferedRect(ctx, drawX, cardY, drawW, cardH, Math.min(22, drawW * 0.22));

      const cardGrad = ctx.createLinearGradient(0, cardY, 0, cardY + cardH);
      if (isCenterCard || isWinnerCard) {
        cardGrad.addColorStop(0, st.mid);
        cardGrad.addColorStop(0.5, '#0b223d');
        cardGrad.addColorStop(1, st.mid);
      } else {
        cardGrad.addColorStop(0, st.outer);
        cardGrad.addColorStop(0.5, st.inner);
        cardGrad.addColorStop(1, st.outer);
      }
      ctx.fillStyle = cardGrad;
      ctx.fill();

      if (isCenterCard || isWinnerCard) {
        ctx.fillStyle = isWinnerCard ? 'rgba(0, 240, 255, 0.18)' : 'rgba(0, 229, 255, 0.11)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.26)';
        ctx.lineWidth = 10;
        ctx.stroke();
      }

      ctx.strokeStyle = isCenterCard || isWinnerCard ? '#c8fcff' : st.accent;
      ctx.lineWidth = isCenterCard || isWinnerCard ? 3.2 : 1.6;
      ctx.stroke();

      if (drawW > 56) {
        ctx.fillStyle = isCenterCard ? '#e0ffff' : st.accent;
        ctx.fillRect(drawX + 20, cardY + 8, drawW - 40, 3);
        ctx.fillRect(drawX + 20, cardY + cardH - 11, drawW - 40, 3);
      }

      if (drawW >= 120) {
        ctx.fillStyle = 'rgba(155, 224, 255, 0.78)';
        ctx.font = `700 18px ${UI_FONT}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(`#${String(item.index + 1).padStart(2, '0')}`, drawX + 22, cardY + 20);

        const probStr = formatProbability(item.slice.probability);
        const metaStr = item.slice.weight > 1 ? `${item.slice.weight}× · ${probStr}` : probStr;
        ctx.fillStyle = isCenterCard ? '#ffffff' : st.accent;
        ctx.textAlign = 'right';
        ctx.fillText(metaStr, drawX + drawW - 22, cardY + 20);
      }

      if (drawW >= 62) {
        const innerMaxW = Math.max(40, drawW - 38);
        const baseFont = Math.min(46, Math.max(22, drawW * 0.132));
        const { lines, fontSize } = fitBoxLabel(
          ctx,
          item.slice.label,
          innerMaxW,
          baseFont,
          18,
          DISPLAY_FONT,
          drawW >= 150
        );
        ctx.font = `800 ${fontSize}px ${DISPLAY_FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        const textY = cardY + cardH * 0.56;
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(4, 7, 15, 0.88)';
        ctx.fillStyle = isCenterCard ? '#ffffff' : st.text;
        if (lines.length === 2) {
          const dy = fontSize * 0.6;
          ctx.strokeText(lines[0], cx, textY - dy);
          ctx.fillText(lines[0], cx, textY - dy);
          ctx.strokeText(lines[1], cx, textY + dy);
          ctx.fillText(lines[1], cx, textY + dy);
        } else {
          ctx.strokeText(lines[0], cx, textY);
          ctx.fillText(lines[0], cx, textY);
        }
      }
      ctx.restore();
    }

    // Sleek high-speed optical laser light trails when spinning fast
    if (spinSpeedRatio > 0.16) {
      const streakCount = Math.min(14, Math.floor(5 + spinSpeedRatio * 10));
      for (let s = 0; s < streakCount; s++) {
        const sy = trackY + 18 + ((s * 53 + Math.floor(timeSec * 120)) % (trackH - 36));
        const len = 90 + spinSpeedRatio * 240;
        const sx =
          (((s * 317 - timeSec * (1100 + spinSpeedRatio * 2400)) % (trackW + len)) + (trackW + len)) %
            (trackW + len) -
          len;
        ctx.fillStyle =
          s % 3 === 0
            ? `rgba(210, 252, 255, ${(spinSpeedRatio * 0.34).toFixed(2)})`
            : `rgba(0, 229, 255, ${(spinSpeedRatio * 0.38).toFixed(2)})`;
        ctx.fillRect(trackPadX + sx, sy, len, 2);
      }
    }

    const edgeW = 148;
    const leftVig = ctx.createLinearGradient(trackPadX, 0, trackPadX + edgeW, 0);
    leftVig.addColorStop(0, 'rgba(4, 7, 15, 0.96)');
    leftVig.addColorStop(1, 'rgba(4, 7, 15, 0)');
    ctx.fillStyle = leftVig;
    ctx.fillRect(trackPadX, trackY, edgeW, trackH);

    const rightVig = ctx.createLinearGradient(trackPadX + trackW - edgeW, 0, trackPadX + trackW, 0);
    rightVig.addColorStop(0, 'rgba(4, 7, 15, 0)');
    rightVig.addColorStop(1, 'rgba(4, 7, 15, 0.96)');
    ctx.fillStyle = rightVig;
    ctx.fillRect(trackPadX + trackW - edgeW, trackY, edgeW, trackH);

    ctx.restore();
  }

  // 4. Razor-Sharp Central Cyan Target-Lock Laser Reticle
  const midX = W * 0.5;
  const kickGlow = Math.min(1, pointerKick);
  ctx.save();
  ctx.strokeStyle = kickGlow > 0.2 ? 'rgba(200, 255, 255, 0.42)' : 'rgba(0, 240, 255, 0.24)';
  ctx.lineWidth = 12 + kickGlow * 8;
  ctx.beginPath();
  ctx.moveTo(midX, trackY - 8);
  ctx.lineTo(midX, trackY + trackH + 8);
  ctx.stroke();

  const laserGrad = ctx.createLinearGradient(midX, trackY - 12, midX, trackY + trackH + 12);
  laserGrad.addColorStop(0, '#00f0ff');
  laserGrad.addColorStop(0.22, '#b8ffff');
  laserGrad.addColorStop(0.5, '#ffffff');
  laserGrad.addColorStop(0.78, '#b8ffff');
  laserGrad.addColorStop(1, '#00f0ff');
  ctx.strokeStyle = laserGrad;
  ctx.lineWidth = 3 + kickGlow * 2.2;
  ctx.beginPath();
  ctx.moveTo(midX, trackY - 10);
  ctx.lineTo(midX, trackY + trackH + 10);
  ctx.stroke();

  // Top & bottom precision reticle triangles
  ctx.fillStyle = '#00f0ff';
  ctx.beginPath();
  ctx.moveTo(midX - 20, trackY - 14);
  ctx.lineTo(midX + 20, trackY - 14);
  ctx.lineTo(midX, trackY + 14);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(midX - 8, trackY - 10);
  ctx.lineTo(midX + 8, trackY - 10);
  ctx.lineTo(midX, trackY + 6);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#00f0ff';
  ctx.beginPath();
  ctx.moveTo(midX - 20, trackY + trackH + 14);
  ctx.lineTo(midX + 20, trackY + trackH + 14);
  ctx.lineTo(midX, trackY + trackH - 14);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(midX - 8, trackY + trackH + 10);
  ctx.lineTo(midX + 8, trackY + trackH + 10);
  ctx.lineTo(midX, trackY + trackH - 6);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 5. Bottom Telemetry Footer Bar + Subtle Equalizer Bars
  const footY = trackY + trackH + 16;
  const footH = H - footY - 14;
  ctx.fillStyle = 'rgba(4, 7, 15, 0.82)';
  ctx.fillRect(24, footY, W - 48, footH);

  for (let side = 0; side < 2; side++) {
    const startX = side === 0 ? 48 : W - 292;
    for (let i = 0; i < 20; i++) {
      const wave = 0.22 + 0.78 * Math.abs(Math.sin(timeSec * (4.2 + spinSpeedRatio * 9) + i * 0.55 + side * 2));
      const bh = 6 + wave * (footH - 22);
      ctx.fillStyle = i % 6 === 0 ? 'rgba(200, 252, 255, 0.72)' : 'rgba(0, 224, 255, 0.58)';
      ctx.fillRect(startX + i * 12, footY + footH - 8 - bh, 6, bh);
    }
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (activeSlice) {
    const probText = formatProbability(activeSlice.probability);
    ctx.fillStyle = '#d8fcff';
    ctx.font = `700 22px ${DISPLAY_FONT}`;
    ctx.fillText(`▶ EN MIRA: ${activeSlice.label.toUpperCase()}  ·  ${probText}`, midX, footY + footH * 0.52);
  } else {
    ctx.fillStyle = '#7cd8ff';
    ctx.font = `700 18px ${DISPLAY_FONT}`;
    ctx.fillText('ESPERANDO DATOS DE OPCIONES...', midX, footY + footH * 0.52);
  }

  if (isCharging && chargeLevel > 0.01) {
    const barW = (W - 48) * Math.min(1, chargeLevel);
    const barGrad = ctx.createLinearGradient(24, 0, W - 24, 0);
    barGrad.addColorStop(0, '#0284c7');
    barGrad.addColorStop(0.65, '#00f0ff');
    barGrad.addColorStop(1, '#ffffff');
    ctx.fillStyle = barGrad;
    ctx.fillRect(24, H - 10, barW, 5);
  }

  ctx.restore();
}

/**
 * Custom GLSL shader for the curved panoramic roulette screen adding subtle
 * animated holographic scanlines, fine flicker-free optical sheen, and crisp readability.
 */
export function createScreenScanlineMaterial(texture) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    fog: false,
    toneMapped: false,
    uniforms: {
      uMap: { value: texture },
      uTime: { value: 0 },
      uCharge: { value: 0 },
      uSpin: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uTime;
      uniform float uCharge;
      uniform float uSpin;
      varying vec2 vUv;

      void main() {
        vec2 uv = vec2(1.0 - vUv.x, vUv.y);
        vec4 tex = texture2D(uMap, uv);

        // Subtle animated horizontal scanlines across the holographic screen
        float fineScan = sin(vUv.y * 290.0 - uTime * 3.4) * 0.5 + 0.5;
        float scanFactor = mix(0.91, 1.04, fineScan);

        // Slow rolling optical refresh wave
        float sweep = smoothstep(0.12, 0.0, abs(fract(vUv.y - uTime * 0.14) - 0.5));
        vec3 col = tex.rgb * scanFactor + vec3(0.0, 0.85, 1.0) * sweep * (0.045 + uCharge * 0.06 + uSpin * 0.03);

        // Subtle curved glass edge vignette
        float edgeVignette = smoothstep(0.0, 0.06, vUv.x) * smoothstep(1.0, 0.94, vUv.x);
        col *= mix(0.84, 1.0, edgeVignette);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Translucent upward volumetric holographic light beam rising continuously from the
 * central podium core toward the curved panoramic screen (Tron / Iron Man projector link).
 */
export function createCoreToScreenBeamMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0.55 },
      uColorCore: { value: new THREE.Color(0x98fbff) },
      uColorEdge: { value: new THREE.Color(0x00a8ff) },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uIntensity;
      uniform vec3 uColorCore;
      uniform vec3 uColorEdge;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;

      void main() {
        vec3 n = normalize(vNormal);
        vec3 v = normalize(vViewPos);
        float facing = abs(dot(n, v));
        float softCylinder = pow(facing, 1.15);

        // Smooth vertical attenuation: strongest near the core lens, softly fanning into the screen
        float baseFade = smoothstep(0.0, 0.1, vUv.y);
        float topFade = smoothstep(1.0, 0.14, vUv.y);
        float coreHot = pow(1.0 - vUv.y, 1.85);

        // Crisp rising holographic light filaments & scan rings
        float rays = 0.58 + 0.42 * sin(vUv.x * 56.548 + uTime * 1.4) * cos(vUv.x * 25.132 - uTime * 0.9);
        float scanPulse = smoothstep(0.075, 0.0, abs(fract(vUv.y * 2.4 - uTime * 0.55) - 0.5));
        float microScan = 0.88 + 0.12 * sin(vUv.y * 140.0 - uTime * 6.5);

        vec3 col = mix(uColorEdge, uColorCore, coreHot * 0.72 + scanPulse * 0.34);
        float alpha = (coreHot * 0.44 + topFade * 0.28 * rays + scanPulse * 0.16) * baseFade * softCylinder * microScan * uIntensity;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.52));
      }
    `,
  });
}

/**
 * Generates crisp semi-transparent dark graphite HUD wing telemetry displays
 * floating beside the main panoramic screen.
 */
export function createSideHudWingTexture(side = 'left', maxAnisotropy = 4) {
  const w = 384;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, w, h);

  // Dark obsidian glass panel with thin chamfered cyan border
  drawChamferedRect(ctx, 12, 12, w - 24, h - 24, 26);
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, 'rgba(13, 19, 34, 0.74)');
  grad.addColorStop(0.5, 'rgba(6, 10, 20, 0.62)');
  grad.addColorStop(1, 'rgba(13, 19, 34, 0.74)');
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(0, 229, 255, 0.58)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Header bar
  ctx.fillStyle = 'rgba(0, 229, 255, 0.1)';
  ctx.fillRect(26, 28, w - 52, 42);
  ctx.fillStyle = '#8ef8ff';
  ctx.font = `700 15px ${DISPLAY_FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(side === 'left' ? '◈ TELEMETRÍA.A1' : '◈ NÚCLEO.EMISOR', 40, 49);

  // Crisp cyan corner bracket
  ctx.fillStyle = '#00f0ff';
  ctx.fillRect(w - 56, 35, 18, 4);
  ctx.fillRect(w - 42, 35, 4, 18);

  if (side === 'left') {
    const metrics = [
      { label: 'FLUJO PLASMA', val: 0.86, col: '#00f0ff' },
      { label: 'ENLACE HOLO', val: 0.94, col: '#67e8f9' },
      { label: 'POTENCIA NÚCLEO', val: 0.74, col: '#38bdf8' },
      { label: 'PRECISIÓN', val: 1.0, col: '#a5f3fc' },
    ];
    metrics.forEach((m, idx) => {
      const y = 104 + idx * 54;
      ctx.fillStyle = 'rgba(176, 232, 255, 0.86)';
      ctx.font = `700 16px ${UI_FONT}`;
      ctx.fillText(m.label, 38, y);
      ctx.fillStyle = 'rgba(18, 34, 58, 0.65)';
      ctx.fillRect(38, y + 14, w - 76, 10);
      ctx.fillStyle = m.col;
      ctx.fillRect(38, y + 14, (w - 76) * m.val, 10);
    });

    // Precision Stark radar ring
    const rx = w * 0.5;
    const ry = 398;
    for (const r of [24, 48, 70]) {
      ctx.strokeStyle = 'rgba(0, 229, 255, 0.36)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(rx, ry, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.strokeStyle = '#9efaff';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(rx, ry);
    ctx.lineTo(rx + 46, ry - 48);
    ctx.stroke();
  } else {
    ctx.strokeStyle = '#00f0ff';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (let x = 0; x <= w - 76; x += 8) {
      const y = 148 + Math.sin(x * 0.055) * 26 * Math.cos(x * 0.018);
      if (x === 0) ctx.moveTo(38 + x, y);
      else ctx.lineTo(38 + x, y);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let x = 0; x <= w - 76; x += 8) {
      const y = 212 + Math.cos(x * 0.045) * 18;
      if (x === 0) ctx.moveTo(38 + x, y);
      else ctx.lineTo(38 + x, y);
    }
    ctx.stroke();

    ctx.font = `700 16px ${UI_FONT}`;
    const lines = [
      'EMISOR CENTRAL :: ACTIVO',
      'ANILLO EXTERNO :: 28 LED',
      'ANILLO INTERNO :: 24 LED',
      'PROYECCIÓN     :: 3D HOLO',
      'LATENCIA SALA  :: < 12ms',
    ];
    lines.forEach((ln, idx) => {
      ctx.fillStyle = idx === 3 ? '#e0ffff' : '#9be8ff';
      ctx.fillText(ln, 38, 286 + idx * 38);
    });
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Renders the crisp 1024×512 floating 3D Winner Hologram card projected straight up
 * out of the podium's central energy core!
 */
export function renderWinnerHologramTexture({ ctx, width, height, winner }) {
  ctx.clearRect(0, 0, width, height);
  if (!winner) return;

  const isChampion = Boolean(winner.isChampion);
  const accent = winner.color || (isChampion ? '#ffd85e' : '#00f0ff');
  const pad = 28;
  const boxW = width - pad * 2;
  const boxH = height - pad * 2;

  // 1. Deep dark graphite translucent hologram glass panel
  ctx.save();
  drawChamferedRect(ctx, pad, pad, boxW, boxH, 38);
  const bg = ctx.createLinearGradient(0, pad, 0, pad + boxH);
  bg.addColorStop(0, 'rgba(13, 19, 34, 0.9)');
  bg.addColorStop(0.5, 'rgba(5, 9, 19, 0.94)');
  bg.addColorStop(1, 'rgba(13, 19, 34, 0.9)');
  ctx.fillStyle = bg;
  ctx.fill();

  ctx.shadowColor = '#00f0ff';
  ctx.shadowBlur = 20;
  ctx.strokeStyle = isChampion ? '#ffe375' : '#6ef8ff';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.restore();

  // Subtle internal '+' holographic grid watermark
  ctx.save();
  drawChamferedRect(ctx, pad + 8, pad + 8, boxW - 16, boxH - 16, 32);
  ctx.clip();
  ctx.strokeStyle = 'rgba(0, 229, 255, 0.12)';
  ctx.lineWidth = 1.4;
  for (let gx = pad + 44; gx < width - pad; gx += 64) {
    for (let gy = pad + 44; gy < height - pad; gy += 56) {
      ctx.beginPath();
      ctx.moveTo(gx - 5, gy);
      ctx.lineTo(gx + 5, gy);
      ctx.moveTo(gx, gy - 5);
      ctx.lineTo(gx, gy + 5);
      ctx.stroke();
    }
  }
  ctx.restore();

  // Precision Stark corner brackets
  ctx.save();
  ctx.strokeStyle = isChampion ? '#ffd54f' : '#00f0ff';
  ctx.shadowColor = isChampion ? '#ffd54f' : '#00f0ff';
  ctx.shadowBlur = 12;
  ctx.lineWidth = 5;
  const bLen = 44;
  const bx0 = pad + 18;
  const by0 = pad + 18;
  const bx1 = width - pad - 18;
  const by1 = height - pad - 18;

  ctx.beginPath();
  ctx.moveTo(bx0, by0 + bLen); ctx.lineTo(bx0, by0); ctx.lineTo(bx0 + bLen, by0);
  ctx.moveTo(bx1 - bLen, by0); ctx.lineTo(bx1, by0); ctx.lineTo(bx1, by0 + bLen);
  ctx.moveTo(bx0, by1 - bLen); ctx.lineTo(bx0, by1); ctx.lineTo(bx0 + bLen, by1);
  ctx.moveTo(bx1 - bLen, by1); ctx.lineTo(bx1, by1); ctx.lineTo(bx1, by1 - bLen);
  ctx.stroke();
  ctx.restore();

  // 2. Top Holographic Telemetry Header
  ctx.save();
  ctx.fillStyle = isChampion ? '#ffe680' : '#7ef9ff';
  ctx.font = `700 22px ${DISPLAY_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const heading = isChampion
    ? '★ GRAN CAMPEÓN DEFINITIVO // HOLOGRAMA ★'
    : '◈ RESULTADO PROYECTADO // NÚCLEO CENTRAL ◈';
  ctx.fillText(heading, width * 0.5, pad + 62);

  ctx.fillStyle = accent;
  ctx.shadowColor = accent;
  ctx.shadowBlur = 14;
  ctx.fillRect(width * 0.5 - 210, pad + 92, 420, 4);
  ctx.restore();

  // 3. HUGE Radiant Winning Option Name
  ctx.save();
  const labelText = String(winner.label || 'GANADOR');
  const { lines, fontSize } = fitBoxLabel(ctx, labelText, boxW - 120, 86, 36, DISPLAY_FONT, true);
  ctx.font = `900 ${fontSize}px ${DISPLAY_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = '#00f0ff';
  ctx.shadowBlur = 22;
  ctx.fillStyle = '#ffffff';

  const centerY = height * 0.54;
  if (lines.length === 2) {
    const dy = fontSize * 0.6;
    ctx.fillText(lines[0], width * 0.5, centerY - dy);
    ctx.fillText(lines[1], width * 0.5, centerY + dy);
  } else {
    ctx.fillText(lines[0], width * 0.5, centerY);
  }
  ctx.restore();

  // 4. Bottom Probability & Telemetry Strip
  ctx.save();
  const probStr =
    typeof winner.probability === 'number' && Number.isFinite(winner.probability)
      ? `PROBABILIDAD ${formatProbability(winner.probability)}`
      : 'OBJETIVO CONFIRMADO';
  const footer = winner.removed ? `${probStr}  ·  ELIMINADO DE LA RULETA` : `${probStr}  ·  PROYECCIÓN ESTABLE`;
  drawChamferedRect(ctx, width * 0.5 - 320, height - pad - 86, 640, 48, 14);
  ctx.fillStyle = 'rgba(0, 224, 255, 0.14)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(0, 240, 255, 0.64)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#d4fdff';
  ctx.font = `700 22px ${UI_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(footer, width * 0.5, height - pad - 62);
  ctx.restore();
}

/**
 * Custom GLSL additive volumetric holographic projection cone erupting vertically
 * out of the central emitter core when a winner lands.
 */
export function createHologramBeamMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uTime: { value: 0 },
      uReveal: { value: 0 },
      uColorA: { value: new THREE.Color(0x7cf9ff) },
      uColorB: { value: new THREE.Color(0x008cff) },
      uAccent: { value: new THREE.Color(0xe0ffff) },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uReveal;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform vec3 uAccent;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;

      void main() {
        if (uReveal <= 0.005) discard;
        float heightMask = smoothstep(uReveal + 0.08, uReveal - 0.12, vUv.y);
        if (heightMask <= 0.001) discard;

        vec3 n = normalize(vNormal);
        vec3 v = normalize(vViewPos);
        float facing = abs(dot(n, v));
        float edgeFade = pow(facing, 0.95);

        float rays = 0.62 + 0.38 * sin(vUv.x * 62.8318 + uTime * 2.2) * cos(vUv.x * 25.1327 - uTime * 1.4);
        float scanWave = smoothstep(0.08, 0.0, abs(fract(vUv.y * 3.0 - uTime * 0.9) - 0.5));
        float fineLines = 0.86 + 0.14 * sin(vUv.y * 140.0 - uTime * 10.0);

        float baseHot = pow(1.0 - vUv.y, 1.85);
        float topFade = smoothstep(1.0, 0.2, vUv.y);

        vec3 col = mix(uColorB, uColorA, baseHot * 0.8 + 0.25);
        col += uAccent * scanWave * 0.35;
        col += vec3(0.85, 1.0, 1.0) * pow(1.0 - vUv.y, 4.5) * 0.85;

        float alpha = (baseHot * 0.62 + topFade * 0.28 * rays + scanWave * 0.2) * edgeFade * fineLines * heightMask * uReveal;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.72));
      }
    `,
  });
}

/**
 * Custom GLSL Hologram Card Shader with laser-wipe materialization,
 * subtle horizontal scanlines, and holographic edge luminance.
 */
export function createHologramCardMaterial(texture) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
    uniforms: {
      uMap: { value: texture },
      uTime: { value: 0 },
      uReveal: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uTime;
      uniform float uReveal;
      varying vec2 vUv;

      void main() {
        if (uReveal <= 0.01) discard;
        float cut = uReveal * 1.08;
        if (vUv.y > cut) discard;

        vec4 tex = texture2D(uMap, vUv);
        if (tex.a < 0.02) discard;

        float scanLine = 0.92 + 0.08 * sin(vUv.y * 220.0 - uTime * 8.0);
        float sweepBar = smoothstep(0.06, 0.0, abs(vUv.y - cut)) * (1.0 - smoothstep(0.92, 1.0, uReveal));
        float pulse = 0.96 + 0.04 * sin(uTime * 5.0);

        vec3 col = tex.rgb * scanLine * pulse + vec3(0.55, 0.98, 1.0) * sweepBar * 1.25;
        float alpha = tex.a * clamp(uReveal * 1.4, 0.0, 1.0);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Subtle additive holographic floor pulse ring radiating across the hex floor around the podium.
 */
export function createCobaltFloorPulseMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uTime: { value: 0 },
      uCharge: { value: 0 },
      uSpin: { value: 0 },
      uColorA: { value: new THREE.Color(0x00f0ff) },
      uColorB: { value: new THREE.Color(0x0284c7) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uCharge;
      uniform float uSpin;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0 || r < 0.66) discard;

        float outerEdge = smoothstep(0.018, 0.0, abs(r - 0.72));
        float waveR = 0.68 + fract(uTime * (0.22 + uCharge * 0.72 + uSpin * 0.45)) * 0.32;
        float pulse = smoothstep(0.045, 0.0, abs(r - waveR)) * (1.0 - (waveR - 0.68) / 0.32);

        vec3 col = uColorA * (outerEdge * 0.72 + pulse * (0.55 + uCharge * 0.8)) + uColorB * 0.25;
        float fade = smoothstep(1.0, 0.76, r) * smoothstep(0.66, 0.71, r);
        float alpha = clamp((outerEdge * 0.52 + pulse) * fade, 0.0, 0.72);
        gl_FragColor = vec4(col, alpha * (0.42 + uCharge * 0.42));
      }
    `,
  });
}
