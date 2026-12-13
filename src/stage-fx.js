import {
  clamp,
  getAnimeThemePalette,
  getChargeTier,
  pickAnimeOnomatopoeia,
} from './utils/anime-fx-logic.js';

const ANIME_FONT_STACK =
  '"Plus Jakarta Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", "Noto Sans JP", sans-serif';

function drawFourPointStar(ctx, x, y, outerR, innerR) {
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

function drawSakuraPetal(ctx, size) {
  ctx.beginPath();
  ctx.moveTo(0, -size);
  ctx.bezierCurveTo(size * 0.9, -size * 0.65, size * 0.85, size * 0.55, 0, size);
  ctx.bezierCurveTo(-size * 0.85, size * 0.55, -size * 0.9, -size * 0.65, 0, -size);
  ctx.closePath();
}

/**
 * Full-stage 60fps canvas engine for:
 *  - 8 bespoke living theme ambient particle atmospheres
 *  - Anime radial speedlines (集中線 / Shūchūsen)
 *  - Ki-charge energy lightning arcs & converging aura rings
 *  - Bold manga/anime katakana onomatopoeias & impact starbursts
 */
export class StageFxEngine {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.themeId = 'imperial';
    this.palette = getAnimeThemePalette('imperial');

    this.width = 640;
    this.height = 640;
    this.dpr = 1;

    // Wheel anchor in stage coordinates
    this.anchorX = 320;
    this.anchorY = 300;
    this.anchorR = 200;

    // Dynamic FX state
    this.suppressAmbient = false;
    this.chargeLevel = 0;
    this.isCharging = false;
    this.spinSpeedRatio = 0;
    this.impactFlash = 0;
    this.impactRings = [];
    this.onomatopoeias = [];
    this.bolts = [];
    this.auraRings = [];
    this.particles = [];
    this.shootingStars = [];

    this.onomCounter = 0;
    this.boltTimer = 0;
    this.auraRingTimer = 0;
    this.shootingStarTimer = 1.6;
    this.speedlinePhase = 0;

    this.prefersReducedMotion =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    this.rafId = null;
    this.lastTime = 0;
    this.running = false;

    this.tick = this.tick.bind(this);
  }

  start() {
    if (!this.ctx || this.running) return;
    this.running = true;
    this.seedAmbientParticles();
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  stop() {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  resize(width, height) {
    if (!this.canvas || width <= 0 || height <= 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.max(120, Math.floor(width));
    this.height = Math.max(120, Math.floor(height));
    this.dpr = dpr;
    this.canvas.width = Math.round(this.width * dpr);
    this.canvas.height = Math.round(this.height * dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    if (this.particles.length === 0) {
      this.seedAmbientParticles();
    }
  }

  setWheelAnchor(cx, cy, radius) {
    if (Number.isFinite(cx) && Number.isFinite(cy) && Number.isFinite(radius)) {
      this.anchorX = cx;
      this.anchorY = cy;
      this.anchorR = Math.max(60, radius);
    }
  }

  setTheme(themeId) {
    this.themeId = themeId || 'imperial';
    this.palette = getAnimeThemePalette(this.themeId);
    this.seedAmbientParticles();
  }

  setChargeState(level, isCharging) {
    this.chargeLevel = clamp(Number(level) || 0, 0, 1);
    this.isCharging = Boolean(isCharging);
  }

  setSpinSpeed(speedRatio) {
    this.spinSpeedRatio = clamp(Number(speedRatio) || 0, 0, 1);
  }

  setSuppressAmbient(suppress) {
    this.suppressAmbient = Boolean(suppress);
  }

  seedAmbientParticles() {
    const kind = this.palette.particleKind;
    const count = this.prefersReducedMotion
      ? 14
      : kind === 'cyber_rain'
        ? 36
        : kind === 'lava_sparks' || kind === 'embers_gold'
          ? 42
          : 34;

    this.particles = [];
    for (let i = 0; i < count; i++) {
      this.particles.push(this.createAmbientParticle(kind, true));
    }
  }

  createAmbientParticle(kind, randomY = false) {
    const w = this.width || 800;
    const h = this.height || 700;
    const x = Math.random() * w;
    const y = randomY ? Math.random() * h : kind === 'cyber_rain' || kind === 'sakura_petals' ? -18 : h + 18;

    if (kind === 'cyber_rain') {
      return {
        kind,
        x,
        y,
        vx: 0,
        vy: 150 + Math.random() * 210,
        len: 18 + Math.random() * 44,
        size: 1.2 + Math.random() * 1.4,
        alpha: 0.16 + Math.random() * 0.36,
        color: Math.random() > 0.32 ? '#00f5ff' : '#ff2a85',
        phase: Math.random() * Math.PI * 2,
      };
    }

    if (kind === 'sakura_petals') {
      return {
        kind,
        x: randomY ? x : Math.random() * (w + 180) - 90,
        y,
        vx: -18 - Math.random() * 28,
        vy: 28 + Math.random() * 38,
        size: 4.5 + Math.random() * 4.5,
        rot: Math.random() * Math.PI * 2,
        rotSpd: (Math.random() - 0.5) * 2.4,
        alpha: 0.45 + Math.random() * 0.38,
        color: Math.random() > 0.35 ? '#f49cb4' : '#ffd8e4',
        phase: Math.random() * Math.PI * 2,
      };
    }

    if (kind === 'starfield') {
      return {
        kind,
        x,
        y: Math.random() * h,
        vx: (Math.random() - 0.5) * 4,
        vy: (Math.random() - 0.5) * 4,
        size: 1.4 + Math.random() * 3.2,
        alpha: 0.25 + Math.random() * 0.65,
        color: Math.random() > 0.4 ? '#d9ccff' : '#7ae9ff',
        phase: Math.random() * Math.PI * 2,
        twinkleSpd: 1.5 + Math.random() * 2.8,
      };
    }

    if (kind === 'abyss_bubbles') {
      return {
        kind,
        x,
        y,
        vx: (Math.random() - 0.5) * 10,
        vy: -(24 + Math.random() * 42),
        size: 2.5 + Math.random() * 7.5,
        alpha: 0.18 + Math.random() * 0.38,
        color: Math.random() > 0.3 ? '#4cf3d8' : '#74cfff',
        phase: Math.random() * Math.PI * 2,
      };
    }

    if (kind === 'lava_sparks') {
      return {
        kind,
        x,
        y,
        vx: (Math.random() - 0.5) * 28,
        vy: -(48 + Math.random() * 92),
        size: 1.6 + Math.random() * 3.4,
        alpha: 0.38 + Math.random() * 0.55,
        color: Math.random() > 0.4 ? '#ff8a24' : '#ffe375',
        phase: Math.random() * Math.PI * 2,
      };
    }

    if (kind === 'candy_stars') {
      const candyColors = ['#ff4c94', '#ffbe0b', '#38c7b0', '#7e6bff'];
      return {
        kind,
        x,
        y,
        vx: (Math.random() - 0.5) * 16,
        vy: -(16 + Math.random() * 26),
        size: 3.5 + Math.random() * 4.5,
        rot: Math.random() * Math.PI * 2,
        rotSpd: (Math.random() - 0.5) * 1.8,
        alpha: 0.36 + Math.random() * 0.36,
        color: candyColors[Math.floor(Math.random() * candyColors.length)],
        phase: Math.random() * Math.PI * 2,
      };
    }

    if (kind === 'champagne_glint') {
      return {
        kind,
        x,
        y,
        vx: (Math.random() - 0.5) * 8,
        vy: -(18 + Math.random() * 34),
        size: 1.8 + Math.random() * 4.5,
        alpha: 0.2 + Math.random() * 0.44,
        color: Math.random() > 0.35 ? '#f5d47a' : '#fff0c2',
        phase: Math.random() * Math.PI * 2,
      };
    }

    // embers_gold (imperial)
    return {
      kind: 'embers_gold',
      x,
      y,
      vx: (Math.random() - 0.5) * 16,
      vy: -(22 + Math.random() * 42),
      size: 1.5 + Math.random() * 3.1,
      alpha: 0.28 + Math.random() * 0.52,
      color: Math.random() > 0.35 ? '#f6dc88' : '#e87e3c',
      phase: Math.random() * Math.PI * 2,
    };
  }

  /**
   * Spawns a stylized manga/anime onomatopoeia callout around the wheel.
   * Keeps left/right flanks clean so callouts never stack or obscure slice text.
   */
  spawnOnomatopoeia(phase, opts = {}) {
    const spec = pickAnimeOnomatopoeia(phase, this.themeId, this.onomCounter++);
    const r = this.anchorR;
    const side = opts.side || (this.onomCounter % 2 === 0 ? 'left' : 'right');
    const dir = side === 'left' ? -1 : 1;

    // Replace any older callout on the same flank so text never overlaps unreadably
    this.onomatopoeias = this.onomatopoeias.filter((o) => o.side !== side);

    let x;
    let y;
    if (phase === 'launch' || phase === 'victory') {
      // Heroic upper-flank manga callout framed cleanly outside the rim
      x = clamp(this.anchorX + dir * (r * 0.98), 118, this.width - 118);
      y = clamp(this.anchorY - r * 0.54, 96, this.height - 155);
    } else if (phase === 'overdrive') {
      x = clamp(this.anchorX + dir * (r * 1.12), 118, this.width - 118);
      y = clamp(this.anchorY - r * 0.16 + (side === 'left' ? -22 : 24), 104, this.height - 165);
    } else if (phase === 'suspense') {
      x = clamp(this.anchorX + dir * (r * 1.06), 102, this.width - 102);
      y = clamp(this.anchorY + (side === 'left' ? -28 : 28), 104, this.height - 155);
    } else {
      // Charge phase: clean left/right flank placement outside the wheel rim
      x = clamp(this.anchorX + dir * (r * 1.14), 108, this.width - 108);
      y = clamp(this.anchorY + (side === 'left' ? -24 : 26), 102, this.height - 165);
    }

    const duration =
      phase === 'victory'
        ? 1.45
        : phase === 'launch'
          ? 1.05
          : phase === 'overdrive'
            ? 0.85
            : 0.82;

    this.onomatopoeias.push({
      ...spec,
      phase,
      side,
      text: opts.text || spec.text,
      subtext: opts.subtext !== undefined ? opts.subtext : spec.subtext,
      x,
      y,
      vx: dir * (phase === 'launch' || phase === 'victory' ? 20 : 8),
      vy: phase === 'suspense' ? -10 : -18,
      life: 0,
      maxLife: duration,
      vibrate: phase === 'charge' || phase === 'overdrive' || phase === 'launch' ? 2.4 : 1.0,
    });

    if (this.onomatopoeias.length > 2) {
      this.onomatopoeias.shift();
    }
  }

  /**
   * Fires an anime impact burst: starburst flash, expanding shockwave rings,
   * lightning discharges, and a single crisp hero manga onomatopoeia!
   */
  triggerImpact(phase = 'launch', intensity = 0.85) {
    const safeInt = clamp(intensity, 0.3, 1.4);
    // Clear lingering charge/overdrive callouts so hero impact text reads with total clarity
    this.onomatopoeias = [];

    if (!this.prefersReducedMotion) {
      this.impactFlash = Math.min(1, 0.42 + safeInt * 0.46);
    }
    this.impactRings.push({
      radius: this.anchorR * 0.55,
      maxRadius: this.anchorR * (1.55 + safeInt * 0.55),
      life: 0,
      maxLife: 0.52,
      color: phase === 'victory' ? this.palette.primary : this.palette.secondary,
      width: 5 + safeInt * 4,
    });
    if (safeInt >= 0.8) {
      this.impactRings.push({
        radius: this.anchorR * 0.35,
        maxRadius: this.anchorR * 1.95,
        life: 0,
        maxLife: 0.68,
        color: '#ffffff',
        width: 3,
      });
    }
    this.spawnOnomatopoeia(phase, { side: phase === 'victory' ? 'right' : 'left' });
    if (phase === 'victory' || safeInt >= 0.95) {
      this.spawnLightningBurst(phase === 'victory' ? 6 : 4);
    }
  }

  spawnLightningBurst(count = 2) {
    if (this.prefersReducedMotion) return;
    for (let b = 0; b < count; b++) {
      const startAngle = Math.random() * Math.PI * 2;
      const span = 0.45 + Math.random() * 0.65;
      const segments = 6 + Math.floor(Math.random() * 4);
      const pts = [];
      for (let i = 0; i <= segments; i++) {
        const frac = i / segments;
        const a = startAngle + frac * span;
        const jitter = i === 0 || i === segments ? 0 : (Math.random() - 0.5) * 24;
        const rad = this.anchorR * (0.98 + Math.random() * 0.14) + jitter;
        pts.push({
          x: this.anchorX + Math.cos(a) * rad,
          y: this.anchorY + Math.sin(a) * rad,
        });
      }
      this.bolts.push({
        pts,
        life: 0,
        maxLife: 0.16 + Math.random() * 0.12,
        color: b % 2 === 0 ? this.palette.primary : this.palette.secondary,
      });
    }
    if (this.bolts.length > 14) {
      this.bolts.splice(0, this.bolts.length - 14);
    }
  }

  tick(now) {
    if (!this.running) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;

    this.update(dt, now);
    this.draw(now);

    this.rafId = requestAnimationFrame(this.tick);
  }

  update(dt, now) {
    const w = this.width;
    const h = this.height;
    const speedMult = this.prefersReducedMotion ? 0.15 : 1 + this.chargeLevel * 1.4 + this.spinSpeedRatio * 1.1;

    // 1. Update ambient theme particles
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (p.kind === 'starfield') {
        p.x = (p.x + p.vx * dt + w) % w;
        p.y = (p.y + p.vy * dt + h) % h;
        continue;
      }

      const sway =
        p.kind === 'sakura_petals'
          ? Math.sin(now * 0.0018 + p.phase) * 22
          : p.kind === 'abyss_bubbles'
            ? Math.sin(now * 0.0022 + p.phase) * 14
            : p.kind === 'embers_gold' || p.kind === 'lava_sparks'
              ? Math.sin(now * 0.003 + p.phase) * 16
              : 0;

      p.x += (p.vx + sway) * dt * (p.kind === 'cyber_rain' ? 1 : speedMult * 0.7);
      p.y += p.vy * dt * speedMult;
      if (p.rotSpd) p.rot += p.rotSpd * dt;

      const outBottom = p.y > h + 30;
      const outTop = p.y < -30;
      const outLeft = p.x < -50;
      const outRight = p.x > w + 50;

      if (
        (p.vy > 0 && outBottom) ||
        (p.vy < 0 && outTop) ||
        outLeft ||
        outRight
      ) {
        this.particles[i] = this.createAmbientParticle(p.kind, false);
      }
    }

    // Cosmic shooting stars
    if (this.palette.particleKind === 'starfield' && !this.prefersReducedMotion) {
      this.shootingStarTimer -= dt;
      if (this.shootingStarTimer <= 0) {
        this.shootingStarTimer = 2.4 + Math.random() * 3.2;
        this.shootingStars.push({
          x: Math.random() * w * 0.8 + w * 0.1,
          y: Math.random() * h * 0.35,
          vx: 360 + Math.random() * 240,
          vy: 140 + Math.random() * 110,
          life: 0,
          maxLife: 0.65,
        });
      }
    }
    for (let i = this.shootingStars.length - 1; i >= 0; i--) {
      const s = this.shootingStars[i];
      s.life += dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (s.life >= s.maxLife) this.shootingStars.splice(i, 1);
    }

    // 2. Charge lightning & converging energy rings
    if (this.isCharging && this.chargeLevel > 0.06 && !this.prefersReducedMotion) {
      this.boltTimer -= dt;
      const boltRate = 0.24 - this.chargeLevel * 0.17;
      if (this.boltTimer <= 0) {
        this.boltTimer = Math.max(0.055, boltRate);
        this.spawnLightningBurst(this.chargeLevel > 0.72 ? 3 : 1);
      }

      this.auraRingTimer -= dt;
      const ringRate = 0.42 - this.chargeLevel * 0.24;
      if (this.auraRingTimer <= 0) {
        this.auraRingTimer = Math.max(0.14, ringRate);
        this.auraRings.push({
          radius: this.anchorR * (1.58 + this.chargeLevel * 0.25),
          targetRadius: this.anchorR * 0.92,
          life: 0,
          maxLife: 0.44 - this.chargeLevel * 0.14,
          color: this.chargeLevel > 0.78 ? this.palette.secondary : this.palette.primary,
        });
      }
    }

    for (let i = this.bolts.length - 1; i >= 0; i--) {
      this.bolts[i].life += dt;
      if (this.bolts[i].life >= this.bolts[i].maxLife) this.bolts.splice(i, 1);
    }

    for (let i = this.auraRings.length - 1; i >= 0; i--) {
      this.auraRings[i].life += dt;
      if (this.auraRings[i].life >= this.auraRings[i].maxLife) this.auraRings.splice(i, 1);
    }

    // 3. Impact flash & rings
    if (this.impactFlash > 0) {
      this.impactFlash = Math.max(0, this.impactFlash - dt * 2.8);
    }
    for (let i = this.impactRings.length - 1; i >= 0; i--) {
      this.impactRings[i].life += dt;
      if (this.impactRings[i].life >= this.impactRings[i].maxLife) this.impactRings.splice(i, 1);
    }

    // 4. Onomatopoeias
    for (let i = this.onomatopoeias.length - 1; i >= 0; i--) {
      const o = this.onomatopoeias[i];
      o.life += dt;
      o.x += o.vx * dt;
      o.y += o.vy * dt;
      o.vx *= Math.pow(0.25, dt);
      o.vy *= Math.pow(0.32, dt);
      if (o.life >= o.maxLife) this.onomatopoeias.splice(i, 1);
    }

    // 5. Speedline phase rotation
    this.speedlinePhase += dt * (4 + this.chargeLevel * 12 + this.spinSpeedRatio * 10);
  }

  draw(now) {
    const ctx = this.ctx;
    if (!ctx) return;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    // Layer 1: Living Theme Ambient Atmosphere (skipped when 3D WebGL handles ambient depth)
    if (!this.suppressAmbient) {
      this.drawAmbientParticles(ctx, now);
    }

    // Layer 2: Anime Radial Speedlines (集中線) during charge, fast spin, or impact
    const chargeTier = getChargeTier(this.chargeLevel);
    const speedlineIntensity = Math.max(
      chargeTier.speedlineAlpha,
      this.spinSpeedRatio > 0.14 ? (this.spinSpeedRatio - 0.14) * 0.78 : 0,
      this.impactFlash * 0.95
    );
    if (speedlineIntensity > 0.04 && !this.prefersReducedMotion) {
      this.drawAnimeSpeedlines(ctx, speedlineIntensity);
    }

    // Layer 3: Converging Ki Charge Rings & Impact Shockwaves
    this.drawRings(ctx);

    // Layer 4: Crackling Ki Lightning Bolts around the wheel
    this.drawLightningBolts(ctx);

    // Layer 5: Impact Starburst Flash
    if (this.impactFlash > 0.02) {
      this.drawImpactFlash(ctx);
    }

    // Layer 6: Manga / Anime Onomatopoeias
    this.drawOnomatopoeias(ctx, now);
  }

  drawAmbientParticles(ctx, now) {
    ctx.save();
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (p.kind === 'cyber_rain') {
        const grad = ctx.createLinearGradient(p.x, p.y - p.len, p.x, p.y);
        grad.addColorStop(0, 'rgba(0, 245, 255, 0)');
        grad.addColorStop(1, p.color);
        ctx.globalAlpha = p.alpha;
        ctx.strokeStyle = grad;
        ctx.lineWidth = p.size;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - p.len);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      } else if (p.kind === 'sakura_petals') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.scale(1, 0.72 + Math.sin(now * 0.003 + p.phase) * 0.22);
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = p.color;
        drawSakuraPetal(ctx, p.size);
        ctx.fill();
        ctx.restore();
      } else if (p.kind === 'starfield') {
        const twinkle = 0.45 + 0.55 * Math.sin(now * 0.001 * p.twinkleSpd + p.phase);
        ctx.globalAlpha = p.alpha * twinkle;
        ctx.fillStyle = p.color;
        if (p.size > 2.4) {
          drawFourPointStar(ctx, p.x, p.y, p.size * 1.8, p.size * 0.45);
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (p.kind === 'abyss_bubbles') {
        ctx.globalAlpha = p.alpha;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = 'rgba(220, 255, 252, 0.45)';
        ctx.beginPath();
        ctx.arc(p.x - p.size * 0.3, p.y - p.size * 0.3, Math.max(0.8, p.size * 0.24), 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'candy_stars') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = p.color;
        drawFourPointStar(ctx, 0, 0, p.size, p.size * 0.42);
        ctx.fill();
        ctx.restore();
      } else {
        // embers_gold, lava_sparks, champagne_glint
        const pulse = 0.65 + 0.35 * Math.sin(now * 0.005 + p.phase);
        ctx.globalAlpha = p.alpha * pulse;
        ctx.fillStyle = p.color;
        ctx.shadowColor = p.color;
        ctx.shadowBlur = p.kind === 'lava_sparks' ? 8 : 5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Cosmic shooting stars
    for (const s of this.shootingStars) {
      const alpha = Math.sin((s.life / s.maxLife) * Math.PI) * 0.85;
      ctx.globalAlpha = alpha;
      const tailX = s.x - s.vx * 0.14;
      const tailY = s.y - s.vy * 0.14;
      const grad = ctx.createLinearGradient(tailX, tailY, s.x, s.y);
      grad.addColorStop(0, 'rgba(180, 220, 255, 0)');
      grad.addColorStop(1, '#ffffff');
      ctx.strokeStyle = grad;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(tailX, tailY);
      ctx.lineTo(s.x, s.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawAnimeSpeedlines(ctx, intensity) {
    const cx = this.anchorX;
    const cy = this.anchorY;
    const maxDist = Math.hypot(this.width, this.height) * 0.85;
    const innerBase = this.anchorR * (1.24 - intensity * 0.24);
    const rayCount = Math.floor(34 + intensity * 44);

    ctx.save();
    for (let i = 0; i < rayCount; i++) {
      // Deterministic jittered anime focus lines (集中線)
      const seed = i * 19.37 + Math.floor(this.speedlinePhase * 3.5) * 0.37;
      const angle = (i / rayCount) * Math.PI * 2 + Math.sin(seed) * 0.032;
      const reachJitter = 0.88 + ((Math.sin(seed * 2.7) + 1) * 0.5) * 0.36;
      const rInner = innerBase * reachJitter;
      const spread = (0.004 + ((Math.cos(seed * 1.9) + 1) * 0.5) * 0.011) * (0.7 + intensity * 0.65);

      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * rInner, cy + Math.sin(angle) * rInner);
      ctx.lineTo(cx + Math.cos(angle - spread) * maxDist, cy + Math.sin(angle - spread) * maxDist);
      ctx.lineTo(cx + Math.cos(angle + spread) * maxDist, cy + Math.sin(angle + spread) * maxDist);
      ctx.closePath();

      const isAccent = i % 3 === 0;
      ctx.fillStyle = isAccent ? this.palette.primary : this.palette.speedline;
      ctx.globalAlpha = clamp(intensity * (isAccent ? 0.42 : 0.26), 0.04, 0.58);
      ctx.fill();
    }
    ctx.restore();
  }

  drawRings(ctx) {
    ctx.save();
    for (const r of this.auraRings) {
      const t = r.life / r.maxLife;
      const curR = r.radius + (r.targetRadius - r.radius) * Math.pow(t, 0.72);
      ctx.globalAlpha = Math.sin(t * Math.PI) * 0.72;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 2.5 + (1 - t) * 2.5;
      ctx.shadowColor = r.color;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(this.anchorX, this.anchorY, curR, 0, Math.PI * 2);
      ctx.stroke();
    }

    for (const ring of this.impactRings) {
      const t = ring.life / ring.maxLife;
      const eased = 1 - Math.pow(1 - t, 3);
      const curR = ring.radius + (ring.maxRadius - ring.radius) * eased;
      ctx.globalAlpha = (1 - t) * 0.82;
      ctx.strokeStyle = ring.color;
      ctx.lineWidth = Math.max(1, ring.width * (1 - t * 0.7));
      ctx.shadowColor = ring.color;
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.arc(this.anchorX, this.anchorY, curR, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawLightningBolts(ctx) {
    if (this.bolts.length === 0) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const bolt of this.bolts) {
      const alpha = 1 - bolt.life / bolt.maxLife;
      ctx.beginPath();
      bolt.pts.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });

      ctx.globalAlpha = alpha * 0.9;
      ctx.strokeStyle = bolt.color;
      ctx.shadowColor = bolt.color;
      ctx.shadowBlur = 14;
      ctx.lineWidth = 4.2;
      ctx.stroke();

      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#ffffff';
      ctx.shadowBlur = 4;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    ctx.restore();
  }

  drawImpactFlash(ctx) {
    ctx.save();
    const grad = ctx.createRadialGradient(
      this.anchorX,
      this.anchorY,
      this.anchorR * 0.2,
      this.anchorX,
      this.anchorY,
      Math.max(this.width, this.height) * 0.75
    );
    grad.addColorStop(0, this.palette.isLight ? 'rgba(255, 255, 255, 0.75)' : 'rgba(255, 252, 235, 0.65)');
    grad.addColorStop(0.35, this.palette.glow);
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.globalAlpha = this.impactFlash * 0.65;
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.width, this.height);
    ctx.restore();
  }

  drawOnomatopoeias(ctx, now) {
    if (this.onomatopoeias.length === 0) return;
    ctx.save();
    for (const o of this.onomatopoeias) {
      const t = o.life / o.maxLife;
      // Snappy manga spring pop-in, solid hold, crisp fade-out
      const popScale =
        t < 0.14
          ? 0.45 + (t / 0.14) * 0.72
          : t < 0.24
            ? 1.17 - ((t - 0.14) / 0.1) * 0.17
            : 1 + t * 0.08;
      const alpha = t < 0.12 ? t / 0.12 : t > 0.72 ? (1 - t) / 0.28 : 1;

      const jitterX = this.prefersReducedMotion
        ? 0
        : Math.sin(now * 0.065 + o.x) * o.vibrate;
      const jitterY = this.prefersReducedMotion
        ? 0
        : Math.cos(now * 0.072 + o.y) * o.vibrate;

      ctx.save();
      ctx.translate(o.x + jitterX, o.y + jitterY);
      ctx.rotate((o.rotationDeg * Math.PI) / 180);
      ctx.scale(popScale * o.scale, popScale * o.scale);
      ctx.globalAlpha = clamp(alpha, 0, 1);

      const fontSize = Math.round(clamp(this.width * 0.044, 24, 42));
      ctx.font = `900 italic ${fontSize}px ${ANIME_FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;

      // Hard comic ink offset drop shadow
      ctx.fillStyle = o.strokeColor;
      ctx.fillText(o.text, 5, 6);

      // Thick dark manga outline
      ctx.lineWidth = Math.max(7, fontSize * 0.22);
      ctx.strokeStyle = o.strokeColor;
      ctx.shadowColor = o.glowColor;
      ctx.shadowBlur = o.isLight ? 8 : 18;
      ctx.strokeText(o.text, 0, 0);

      // Crisp inner highlight rim
      ctx.shadowBlur = 0;
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = '#ffffff';
      ctx.strokeText(o.text, 0, 0);

      // Vibrant manga gradient fill
      const fillGrad = ctx.createLinearGradient(0, -fontSize * 0.55, 0, fontSize * 0.55);
      fillGrad.addColorStop(0, '#ffffff');
      fillGrad.addColorStop(0.32, o.primaryColor);
      fillGrad.addColorStop(1, o.secondaryColor);
      ctx.fillStyle = fillGrad;
      ctx.fillText(o.text, 0, 0);

      // Optional crisp Spanish comic sub-tag
      if (o.subtext) {
        const subFont = Math.max(10, Math.round(fontSize * 0.34));
        ctx.font = `800 italic ${subFont}px ${ANIME_FONT_STACK}`;
        const tw = ctx.measureText(o.subtext).width;
        const padX = 8;
        const boxH = subFont + 6;
        const boxY = fontSize * 0.54;

        ctx.fillStyle = o.strokeColor;
        ctx.beginPath();
        ctx.moveTo(-tw / 2 - padX + 4, boxY - boxH / 2);
        ctx.lineTo(tw / 2 + padX + 4, boxY - boxH / 2);
        ctx.lineTo(tw / 2 + padX - 4, boxY + boxH / 2);
        ctx.lineTo(-tw / 2 - padX - 4, boxY + boxH / 2);
        ctx.closePath();
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = o.primaryColor;
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.fillText(o.subtext, 0, boxY + 0.5);
      }

      ctx.restore();
    }
    ctx.restore();
  }
}
