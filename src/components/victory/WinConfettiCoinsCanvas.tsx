import React, { useEffect, useRef } from 'react';
import type { VictoryLevel } from './victoryConfig';

interface WinConfettiCoinsCanvasProps {
  level: VictoryLevel;
  multiplier: 1 | 2 | 3;
  compact: boolean;
  skipped: boolean;
}

interface GoldCoin {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  spin: number;
  spinSpeed: number;
  rot: number;
  rotSpeed: number;
  bounces: number;
}

interface ConfettiPiece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  color: string;
  tilt: number;
  tiltSpeed: number;
  swayPhase: number;
}

interface FireworkSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  size: number;
  life: number;
  maxLife: number;
}

const CONFETTI_COLORS = [
  '#f0c24b',
  '#fff1b8',
  '#38b6ff',
  '#ffffff',
  '#e63946',
  '#c58cff',
];

const FIREWORK_COLORS = ['#ffe066', '#38b6ff', '#c58cff', '#ffffff', '#ff758f'];

/**
 * Lightweight 60 FPS HTML5 Canvas physics overlay for Win Celebrations:
 * - Gold coins burst from screen center with gravity, 3D spin, and floor bounce
 * - Confetti rains down for ~2.0 seconds
 * - 3x wins trigger a bigger burst + multi-point canvas fireworks
 * All effects complete cleanly under 2.4 seconds and never block pointer events.
 */
export const WinConfettiCoinsCanvas: React.FC<WinConfettiCoinsCanvasProps> = ({
  level,
  multiplier,
  compact,
  skipped,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (skipped) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let width = canvas.clientWidth || window.innerWidth;
    let height = canvas.clientHeight || window.innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const is3x = multiplier >= 3 || level === 3;
    const is2x = multiplier === 2 || level === 2;

    const coinCount = compact
      ? is3x
        ? 28
        : is2x
          ? 20
          : 14
      : is3x
        ? 46
        : is2x
          ? 32
          : 22;

    const confettiCount = compact
      ? is3x
        ? 60
        : 42
      : is3x
        ? 110
        : 76;

    const cx = width * 0.5;
    const cy = height * 0.48;
    const floorY = height - 16;

    // 1. Gold Coins bursting from center with physics
    const coins: GoldCoin[] = Array.from({ length: coinCount }, () => {
      const angle = Math.random() * Math.PI * 2;
      const speed = (is3x ? 5.5 : 4.2) + Math.random() * (is3x ? 7.5 : 5.5);
      return {
        x: cx + (Math.random() - 0.5) * 24,
        y: cy + (Math.random() - 0.5) * 20,
        vx: Math.cos(angle) * speed * (compact ? 0.78 : 1),
        vy: Math.sin(angle) * speed - (3.8 + Math.random() * 4.5),
        radius: (compact ? 7 : 9) + Math.random() * 4,
        spin: Math.random() * Math.PI * 2,
        spinSpeed: 0.18 + Math.random() * 0.22,
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 0.14,
        bounces: 0,
      };
    });

    // 2. Confetti raining down for 2 seconds
    const confetti: ConfettiPiece[] = Array.from({ length: confettiCount }, () => ({
      x: Math.random() * width,
      y: -20 - Math.random() * (height * 0.45),
      vx: (Math.random() - 0.5) * 1.8,
      vy: 2.8 + Math.random() * 3.8,
      w: 6 + Math.random() * 6,
      h: 4 + Math.random() * 5,
      color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
      tilt: Math.random() * Math.PI * 2,
      tiltSpeed: 0.08 + Math.random() * 0.12,
      swayPhase: Math.random() * Math.PI * 2,
    }));

    // 3. Canvas Fireworks for 3x wins
    const sparks: FireworkSpark[] = [];
    const spawnFirework = (fx: number, fy: number) => {
      const count = compact ? 18 : 28;
      const tone = FIREWORK_COLORS[Math.floor(Math.random() * FIREWORK_COLORS.length)];
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.2;
        const speed = 2.6 + Math.random() * 4.6;
        sparks.push({
          x: fx,
          y: fy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          color: tone,
          size: 2.2 + Math.random() * 2.2,
          life: 0,
          maxLife: 520 + Math.random() * 260,
        });
      }
    };

    const fwTimers: number[] = [];
    if (is3x) {
      spawnFirework(width * 0.24, height * 0.28);
      fwTimers.push(
        window.setTimeout(() => spawnFirework(width * 0.76, height * 0.26), 240),
        window.setTimeout(() => spawnFirework(width * 0.5, height * 0.2), 520),
        window.setTimeout(() => spawnFirework(width * 0.3, height * 0.56), 780),
        window.setTimeout(() => spawnFirework(width * 0.72, height * 0.54), 980)
      );
    }

    const totalDuration = 2320;
    const fadeStart = 1850;
    const startTime = performance.now();
    let lastTime = startTime;
    let rafId = 0;

    const frame = (now: number) => {
      const elapsed = now - startTime;
      const dt = Math.min(2.2, (now - lastTime) / 16.667);
      lastTime = now;

      ctx.clearRect(0, 0, width, height);

      const globalAlpha =
        elapsed > fadeStart
          ? Math.max(0, 1 - (elapsed - fadeStart) / (totalDuration - fadeStart))
          : 1;

      ctx.save();
      ctx.globalAlpha = globalAlpha;

      // Update & draw Confetti (2s rain)
      if (elapsed <= 2280) {
        for (const p of confetti) {
          p.swayPhase += 0.06 * dt;
          p.x += (p.vx + Math.sin(p.swayPhase) * 0.9) * dt;
          p.y += p.vy * dt;
          p.tilt += p.tiltSpeed * dt;

          if (p.y > height + 16 && elapsed < 1500) {
            p.y = -14;
            p.x = Math.random() * width;
          }

          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.tilt);
          ctx.scale(1, Math.cos(p.tilt * 1.4));
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          ctx.restore();
        }
      }

      // Update & draw Gold Coins (gravity + rotation + bounce)
      const gravity = 0.42;
      for (const c of coins) {
        c.vy += gravity * dt;
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        c.spin += c.spinSpeed * dt;
        c.rot += c.rotSpeed * dt;

        if (c.y + c.radius >= floorY && c.vy > 0) {
          c.y = floorY - c.radius;
          c.vy = -c.vy * 0.52;
          c.vx *= 0.84;
          c.bounces += 1;
        }

        if (c.x < c.radius || c.x > width - c.radius) {
          c.vx *= -0.75;
          c.x = Math.max(c.radius, Math.min(width - c.radius, c.x));
        }

        const scaleX = Math.max(0.2, Math.abs(Math.cos(c.spin)));
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.rotate(c.rot);
        ctx.scale(scaleX, 1);

        // Metallic gold coin body
        const grad = ctx.createRadialGradient(-c.radius * 0.3, -c.radius * 0.3, 1, 0, 0, c.radius);
        grad.addColorStop(0, '#fff7cc');
        grad.addColorStop(0.5, '#f0c24b');
        grad.addColorStop(1, '#a97114');
        ctx.beginPath();
        ctx.arc(0, 0, c.radius, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = '#ffe999';
        ctx.stroke();

        // Inner "$" emblem
        ctx.fillStyle = '#734a08';
        ctx.font = `bold ${Math.round(c.radius * 1.15)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('$', 0, 0.5);

        ctx.restore();
      }

      // Update & draw 3x Fireworks sparks
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.life += dt * 16.667;
        if (s.life >= s.maxLife) {
          sparks.splice(i, 1);
          continue;
        }
        s.vy += 0.08 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;

        const alpha = Math.max(0, 1 - s.life / s.maxLife);
        ctx.save();
        ctx.globalAlpha = globalAlpha * alpha;
        ctx.fillStyle = s.color;
        ctx.shadowColor = s.color;
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      ctx.restore();

      if (elapsed < totalDuration) {
        rafId = window.requestAnimationFrame(frame);
      } else {
        ctx.clearRect(0, 0, width, height);
      }
    };

    rafId = window.requestAnimationFrame(frame);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      fwTimers.forEach((id) => window.clearTimeout(id));
    };
  }, [level, multiplier, compact, skipped]);

  if (skipped) return null;

  return (
    <canvas
      ref={canvasRef}
      className="vc-fx-canvas"
      data-testid="win-confetti-coins-canvas"
      aria-hidden="true"
    />
  );
};
