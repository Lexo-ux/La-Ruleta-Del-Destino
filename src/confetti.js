import { DEFAULT_THEME_ID, getTheme } from './utils/themes.js';

/**
 * Lightweight HiDPI canvas confetti celebration burst, synced with active visual theme.
 */
export class ConfettiCannon {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.particles = [];
    this.rafId = null;
    this.lastTime = 0;
    this.themeId = DEFAULT_THEME_ID;

    this.resize = this.resize.bind(this);
    this.tick = this.tick.bind(this);
    window.addEventListener('resize', this.resize);
    this.resize();
  }

  setTheme(themeId) {
    this.themeId = themeId || DEFAULT_THEME_ID;
  }

  resize() {
    if (!this.canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.width = width;
    this.height = height;
    this.dpr = dpr;
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
  }

  burst({ grand = false } = {}) {
    if (!this.ctx) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    this.resize();

    const isCyberMicro = this.themeId === 'cyber';
    const colors = getTheme(this.themeId).confetti;
    const baseCount = isCyberMicro
      ? Math.min(72, Math.max(42, Math.floor(this.width / 16)))
      : Math.min(130, Math.max(68, Math.floor(this.width / 8)));
    const count = grand ? Math.round(baseCount * 1.5) : baseCount;
    const origins = isCyberMicro
      ? [{ x: this.width * 0.5, y: this.height * 0.52 }]
      : [
          { x: this.width * 0.5, y: this.height * 0.42 },
          { x: this.width * 0.25, y: this.height * 0.48 },
          { x: this.width * 0.75, y: this.height * 0.48 },
        ];

    for (let i = 0; i < count; i++) {
      const origin = origins[i % origins.length];
      const angle = isCyberMicro
        ? -Math.PI / 2 + (Math.random() - 0.5) * 1.45
        : -Math.PI / 2 + (Math.random() - 0.5) * 2.05;
      const speed = isCyberMicro
        ? (grand ? 240 : 190) + Math.random() * 290
        : (grand ? 420 : 340) + Math.random() * 540;
      const roll = Math.random();
      const shape = isCyberMicro ? 'micro-glow' : roll < 0.22 ? 'circle' : roll < 0.4 ? 'diamond' : 'ribbon';

      this.particles.push({
        x: origin.x + (Math.random() - 0.5) * (isCyberMicro ? 76 : 28),
        y: origin.y + (Math.random() - 0.5) * (isCyberMicro ? 36 : 22),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (isCyberMicro ? 90 : grand ? 120 : 80),
        size: isCyberMicro ? 1.8 + Math.random() * 2.2 : (grand ? 7 : 6) + Math.random() * 6,
        aspect: 0.45 + Math.random() * 0.45,
        color: colors[i % colors.length],
        rotation: Math.random() * Math.PI * 2,
        rotationSpeed: (Math.random() - 0.5) * 11,
        tiltPhase: Math.random() * Math.PI * 2,
        tiltSpeed: 6 + Math.random() * 6,
        alpha: 1,
        life: 0,
        maxLife: (grand ? 2.6 : 2.0) + Math.random() * 1.0,
        shape,
        gravityScale: isCyberMicro ? 0.24 : 1,
      });
    }

    if (!this.rafId) {
      this.lastTime = performance.now();
      this.rafId = requestAnimationFrame(this.tick);
    }
  }

  tick(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;

    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    const gravity = 820;
    const drag = 0.985;

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;

      if (p.life >= p.maxLife || p.y > this.height + 40) {
        this.particles.splice(i, 1);
        continue;
      }

      p.vx *= Math.pow(drag, dt * 60);
      p.vy = p.vy * Math.pow(drag, dt * 60) + gravity * (p.gravityScale ?? 1) * dt;
      p.x += p.vx * dt + Math.sin(p.life * 5 + p.tiltPhase) * 18 * dt;
      p.y += p.vy * dt;
      p.rotation += p.rotationSpeed * dt;
      p.tiltPhase += p.tiltSpeed * dt;

      const fadeStart = p.maxLife * 0.65;
      p.alpha =
        p.life > fadeStart
          ? Math.max(0, 1 - (p.life - fadeStart) / (p.maxLife - fadeStart))
          : 1;

      ctx.save();
      ctx.globalAlpha = p.alpha;
      ctx.translate(p.x, p.y);
      ctx.fillStyle = p.color;

      if (p.shape === 'micro-glow') {
        ctx.globalCompositeOperation = 'lighter';
        // Soft outer luminous halo
        ctx.globalAlpha = p.alpha * 0.28;
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 2.5, 0, Math.PI * 2);
        ctx.fill();
        // Crisp bright micro core
        ctx.globalAlpha = p.alpha * 0.92;
        ctx.fillStyle = '#e8ffff';
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.8, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.shape === 'circle') {
        ctx.rotate(p.rotation);
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.42, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.shape === 'diamond') {
        ctx.rotate(p.rotation);
        const s = p.size * 0.55;
        ctx.beginPath();
        ctx.moveTo(0, -s);
        ctx.lineTo(s * 0.7, 0);
        ctx.lineTo(0, s);
        ctx.lineTo(-s * 0.7, 0);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.rotate(p.rotation);
        const flipScale = Math.cos(p.tiltPhase);
        ctx.scale(1, Math.max(0.2, Math.abs(flipScale)));
        ctx.fillRect(
          -p.size / 2,
          (-p.size * p.aspect) / 2,
          p.size,
          p.size * p.aspect
        );
      }
      ctx.restore();
    }

    if (this.particles.length > 0) {
      this.rafId = requestAnimationFrame(this.tick);
    } else {
      ctx.clearRect(0, 0, this.width, this.height);
      this.rafId = null;
    }
  }

  destroy() {
    window.removeEventListener('resize', this.resize);
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }
}
