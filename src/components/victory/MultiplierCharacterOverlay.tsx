import React, { useEffect, useRef, useState } from 'react';
import { formatSignedMoney } from '../../game/rules89';
import { victorySoundManager } from '../../audio/victorySoundManager';
import { isCompactPerformanceMode } from './victoryConfig';
import type { MultiplierDramaEvent } from './characterCelebrationConfig';
import './MultiplierCharacterOverlay.css';

interface MultiplierCharacterOverlayProps {
  event: MultiplierDramaEvent | null;
  onComplete: () => void;
  onTableShake?: (kind: 'normal' | 'dramatic') => void;
}

interface CoinParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  spin: number;
  vSpin: number;
  tilt: number;
  alpha: number;
  sparkle: boolean;
  color: string;
}

/**
 * Lightweight HTML5 Canvas coin shower (2x) and card-shatter golden burst (3x).
 * Strictly capped at <= 80 particles (desktop) / <= 48 (compact mobile) for 60 FPS.
 */
const CharacterParticlesCanvas: React.FC<{
  mode: 'wealth_rain' | 'gambler_burst';
  compact: boolean;
  reducedMotion: boolean;
}> = ({ mode, compact, reducedMotion }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (reducedMotion) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let w = canvas.clientWidth || window.innerWidth;
    let h = canvas.clientHeight || window.innerHeight;
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const onResize = () => {
      if (!canvas) return;
      w = canvas.clientWidth || window.innerWidth;
      h = canvas.clientHeight || window.innerHeight;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    window.addEventListener('resize', onResize);

    // Strictly cap coin/sparkle particles <= 80 for smooth mid-range mobile FPS
    const maxParticles = mode === 'wealth_rain' ? (compact ? 42 : 68) : compact ? 48 : 78;
    const particles: CoinParticle[] = [];

    if (mode === 'wealth_rain') {
      for (let i = 0; i < maxParticles; i++) {
        const isSpark = i % 4 === 0;
        particles.push({
          x: Math.random() * w,
          y: -20 - Math.random() * h * 0.75,
          vx: (Math.random() - 0.5) * 95,
          vy: 165 + Math.random() * 240,
          r: isSpark ? 3.5 + Math.random() * 3.5 : 7 + Math.random() * 5,
          spin: Math.random() * Math.PI * 2,
          vSpin: (Math.random() > 0.5 ? 1 : -1) * (5 + Math.random() * 7),
          tilt: Math.random() * Math.PI,
          alpha: 1,
          sparkle: isSpark,
          color: i % 5 === 0 ? '#ff4d4f' : '#ffd859',
        });
      }
    }

    let burstSpawned = false;
    const spawnGamblerBurst = () => {
      if (burstSpawned) return;
      burstSpawned = true;
      const cx = w * 0.5;
      const cy = h * 0.46;
      for (let i = 0; i < maxParticles; i++) {
        const angle = (Math.PI * 2 * i) / maxParticles + (Math.random() - 0.5) * 0.35;
        const speed = 150 + Math.random() * 440;
        const isSpark = i % 3 === 0;
        particles.push({
          x: cx + (Math.random() - 0.5) * 28,
          y: cy + (Math.random() - 0.5) * 28,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 120,
          r: isSpark ? 3 + Math.random() * 4.5 : 7 + Math.random() * 5.5,
          spin: Math.random() * Math.PI * 2,
          vSpin: (Math.random() > 0.5 ? 1 : -1) * (6 + Math.random() * 9),
          tilt: Math.random() * Math.PI,
          alpha: 1,
          sparkle: isSpark,
          color: i % 4 === 0 ? '#fff4b8' : i % 5 === 0 ? '#38b6ff' : '#f4c430',
        });
      }
    };

    const startTime = performance.now();
    let lastTime = startTime;
    let rafId = 0;

    const frame = (now: number) => {
      const elapsed = now - startTime;
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      if (mode === 'gambler_burst' && elapsed >= 1020 && !burstSpawned) {
        spawnGamblerBurst();
      }

      ctx.clearRect(0, 0, w, h);

      for (const p of particles) {
        p.vy += (mode === 'wealth_rain' ? 320 : 560) * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.spin += p.vSpin * dt;

        if (mode === 'wealth_rain' && p.y > h + 24 && elapsed < 1450) {
          p.y = -18;
          p.x = Math.random() * w;
          p.vy = 160 + Math.random() * 190;
        }

        if (mode === 'gambler_burst' && elapsed > 2150) {
          p.alpha = Math.max(0, 1 - (elapsed - 2150) / 550);
        } else if (mode === 'wealth_rain' && elapsed > 1600) {
          p.alpha = Math.max(0, 1 - (elapsed - 1600) / 420);
        }

        if (p.alpha <= 0.02) continue;

        ctx.save();
        ctx.globalAlpha = p.alpha;
        ctx.translate(p.x, p.y);

        if (p.sparkle) {
          ctx.rotate(p.spin * 0.5);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          const s = p.r;
          ctx.moveTo(0, -s * 1.5);
          ctx.lineTo(s * 0.35, -s * 0.35);
          ctx.lineTo(s * 1.5, 0);
          ctx.lineTo(s * 0.35, s * 0.35);
          ctx.lineTo(0, s * 1.5);
          ctx.lineTo(-s * 0.35, s * 0.35);
          ctx.lineTo(-s * 1.5, 0);
          ctx.lineTo(-s * 0.35, -s * 0.35);
          ctx.closePath();
          ctx.fill();
        } else {
          // 3D tumbling metallic gold coin
          const sx = Math.max(0.18, Math.abs(Math.cos(p.spin)));
          ctx.rotate(p.tilt);
          ctx.scale(sx, 1);

          const grad = ctx.createRadialGradient(-p.r * 0.3, -p.r * 0.3, p.r * 0.1, 0, 0, p.r);
          grad.addColorStop(0, '#fff7cc');
          grad.addColorStop(0.5, '#f4c430');
          grad.addColorStop(1, '#9f6b10');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(0, 0, p.r, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = '#ffe999';
          ctx.lineWidth = 1.2;
          ctx.stroke();

          // Traditional square coin hole accent
          ctx.fillStyle = '#7a4d08';
          const hole = p.r * 0.34;
          ctx.fillRect(-hole * 0.5, -hole * 0.5, hole, hole);
        }
        ctx.restore();
      }

      if (elapsed < 3100) {
        rafId = window.requestAnimationFrame(frame);
      }
    };

    rafId = window.requestAnimationFrame(frame);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
    };
  }, [mode, compact, reducedMotion]);

  if (reducedMotion) return null;

  return (
    <canvas
      ref={canvasRef}
      className="mco-particles-canvas"
      aria-hidden="true"
    />
  );
};

/**
 * Dimensional multi-layered 3D SVG God of Wealth (財神)
 * Traditional red/gold imperial robe, winged official hat (官帽), jovial expression,
 * flowing beard, and separate front-parallax giant glowing Gold Ingot (金元寶).
 */
const GodOfWealth3DFigure: React.FC<{ mini?: boolean }> = ({ mini = false }) => (
  <div className={`mco-figure-3d mco-caishen-3d ${mini ? 'mco-figure-3d--mini' : ''}`}>
    {/* Back rim-glow shadow layer */}
    <div className="mco-caishen-aura" aria-hidden="true" />

    {/* Mid-depth character body SVG */}
    <svg
      viewBox="0 0 260 280"
      className="mco-character-svg mco-caishen-svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="cs-robe-red" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#f0323a" />
          <stop offset="48%" stopColor="#b9121e" />
          <stop offset="100%" stopColor="#6c0710" />
        </linearGradient>
        <linearGradient id="cs-gold" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fff3b0" />
          <stop offset="45%" stopColor="#f3be3d" />
          <stop offset="100%" stopColor="#9c660e" />
        </linearGradient>
        <radialGradient id="cs-skin" cx="44%" cy="38%" r="58%">
          <stop offset="0%" stopColor="#ffead1" />
          <stop offset="65%" stopColor="#f2c499" />
          <stop offset="100%" stopColor="#d49668" />
        </radialGradient>
        <linearGradient id="cs-hat" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#35181b" />
          <stop offset="60%" stopColor="#1b0a0d" />
          <stop offset="100%" stopColor="#0e0506" />
        </linearGradient>
        <filter id="cs-drop" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="8" stdDeviation="6" floodColor="#000000" floodOpacity="0.48" />
        </filter>
      </defs>

      <g filter="url(#cs-drop)">
        {/* Official Hat Wings (官帽帽翅) */}
        <path
          d="M66 72 C32 66, 12 52, 10 38 C24 34, 48 44, 72 58 Z"
          fill="url(#cs-gold)"
          stroke="#754608"
          strokeWidth="2"
        />
        <path
          d="M194 72 C228 66, 248 52, 250 38 C236 34, 212 44, 188 58 Z"
          fill="url(#cs-gold)"
          stroke="#754608"
          strokeWidth="2"
        />
        <path d="M18 44 Q42 46 66 62" stroke="#b9121e" strokeWidth="3" fill="none" />
        <path d="M242 44 Q218 46 194 62" stroke="#b9121e" strokeWidth="3" fill="none" />

        {/* Imperial Official Hat Crown */}
        <path
          d="M84 74 C82 36, 98 16, 130 16 C162 16, 178 36, 176 74 Z"
          fill="url(#cs-hat)"
          stroke="url(#cs-gold)"
          strokeWidth="3"
        />
        <rect x="76" y="64" width="108" height="16" rx="7" fill="url(#cs-gold)" stroke="#7a4c09" strokeWidth="2" />
        {/* Hat Center Medallion & Red Tassel Gem */}
        <circle cx="130" cy="48" r="14" fill="url(#cs-gold)" stroke="#7a4c09" strokeWidth="2" />
        <circle cx="130" cy="48" r="8" fill="#d91e2a" />
        <circle cx="127" cy="45" r="2.6" fill="#fff6d1" opacity="0.9" />

        {/* Ears */}
        <ellipse cx="82" cy="112" rx="10" ry="15" fill="url(#cs-skin)" stroke="#b87c52" strokeWidth="1.5" />
        <ellipse cx="178" cy="112" rx="10" ry="15" fill="url(#cs-skin)" stroke="#b87c52" strokeWidth="1.5" />

        {/* Imperial Red & Gold Robe */}
        <path
          d="M36 270 C38 206, 56 164, 92 152 L168 152 C204 164, 222 206, 224 270 Z"
          fill="url(#cs-robe-red)"
          stroke="url(#cs-gold)"
          strokeWidth="3.5"
        />
        {/* Gold Shoulder Pauldrons & Embroidered Collar */}
        <path
          d="M72 158 Q130 198 188 158 L174 146 Q130 176 86 146 Z"
          fill="url(#cs-gold)"
          stroke="#7a4c09"
          strokeWidth="2"
        />
        {/* Robe Center Gold Brocade Panel */}
        <path
          d="M108 176 L152 176 L158 268 L102 268 Z"
          fill="#8f0d16"
          stroke="url(#cs-gold)"
          strokeWidth="2.5"
        />
        {/* Jade & Gold Imperial Waist Belt */}
        <rect x="64" y="232" width="132" height="18" rx="8" fill="url(#cs-gold)" stroke="#7a4c09" strokeWidth="2" />
        <rect x="116" y="229" width="28" height="24" rx="5" fill="#188b5a" stroke="#fff2b2" strokeWidth="2" />

        {/* Wide Sleeves holding the front ingot */}
        <path
          d="M44 218 C36 184, 58 168, 86 176 L98 228 C74 236, 52 234, 44 218 Z"
          fill="url(#cs-robe-red)"
          stroke="url(#cs-gold)"
          strokeWidth="2.5"
        />
        <path
          d="M216 218 C224 184, 202 168, 174 176 L162 228 C186 236, 208 234, 216 218 Z"
          fill="url(#cs-robe-red)"
          stroke="url(#cs-gold)"
          strokeWidth="2.5"
        />

        {/* Jovial Dimensional Face */}
        <ellipse cx="130" cy="112" rx="46" ry="42" fill="url(#cs-skin)" stroke="#b87c52" strokeWidth="1.8" />
        {/* Rosy Cheeks */}
        <ellipse cx="101" cy="118" rx="9" ry="5.5" fill="#f06b6b" opacity="0.45" />
        <ellipse cx="159" cy="118" rx="9" ry="5.5" fill="#f06b6b" opacity="0.45" />
        {/* Happy Arched Brows & Smiling Eyes */}
        <path d="M98 96 Q110 88 121 95" stroke="#221716" strokeWidth="3.5" strokeLinecap="round" fill="none" />
        <path d="M139 95 Q150 88 162 96" stroke="#221716" strokeWidth="3.5" strokeLinecap="round" fill="none" />
        <path d="M101 108 Q111 101 120 108" stroke="#1e1210" strokeWidth="3.5" strokeLinecap="round" fill="none" />
        <path d="M140 108 Q149 101 159 108" stroke="#1e1210" strokeWidth="3.5" strokeLinecap="round" fill="none" />
        {/* Nose & Cheerful Laughing Smile */}
        <ellipse cx="130" cy="116" rx="5.5" ry="4" fill="#df9e72" />
        <path d="M114 128 Q130 140 146 128" fill="#8e1820" stroke="#471014" strokeWidth="1.5" />
        <path d="M118 129 Q130 134 142 129" fill="#fffaf0" />

        {/* Flowing Silky Traditional Beard & Mustache */}
        <path
          d="M90 128 C96 168, 112 192, 130 198 C148 192, 164 168, 170 128 C156 144, 144 146, 130 146 C116 146, 104 144, 90 128 Z"
          fill="#1b1a1f"
          stroke="#4b4752"
          strokeWidth="1.5"
        />
        <path d="M114 150 Q117 174 124 188 M130 148 L130 192 M146 150 Q143 174 136 188" stroke="#6f6a78" strokeWidth="1.8" strokeLinecap="round" opacity="0.65" />
        <path
          d="M129 124 Q108 118 92 132 Q108 134 126 129 M131 124 Q152 118 168 132 Q152 134 134 129"
          fill="#222028"
        />
      </g>
    </svg>

    {/* Front Parallax Layer: Giant Glowing Gold Ingot (金元寶) */}
    <div className="mco-ingot-layer" data-testid="caishen-gold-ingot">
      <svg viewBox="0 0 180 104" className="mco-ingot-svg" aria-hidden="true">
        <defs>
          <linearGradient id="ingot-body" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#fff9cc" />
            <stop offset="32%" stopColor="#ffd84d" />
            <stop offset="72%" stopColor="#d49218" />
            <stop offset="100%" stopColor="#8a5607" />
          </linearGradient>
          <radialGradient id="ingot-dome" cx="42%" cy="30%" r="65%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="35%" stopColor="#ffe57f" />
            <stop offset="100%" stopColor="#c78312" />
          </radialGradient>
        </defs>
        {/* Center Raised Gold Dome */}
        <ellipse cx="90" cy="40" rx="42" ry="26" fill="url(#ingot-dome)" stroke="#8c5a09" strokeWidth="2.5" />
        {/* Boat-Shaped Ingot Wings */}
        <path
          d="M14 40 C24 88, 56 96, 90 96 C124 96, 156 88, 166 40 C142 56, 118 60, 90 60 C62 60, 38 56, 14 40 Z"
          fill="url(#ingot-body)"
          stroke="#8a5607"
          strokeWidth="2.8"
        />
        {/* Specular Rim & Embossed 財 Character */}
        <path d="M26 48 Q90 70 154 48" stroke="#fff8d6" strokeWidth="2.8" fill="none" opacity="0.82" />
        <text
          x="90"
          y="85"
          textAnchor="middle"
          fontSize="24"
          fontWeight="900"
          fill="#8c4d05"
          fontFamily="serif"
        >
          財
        </text>
      </svg>
      <span className="mco-ingot-sparkle mco-ingot-sparkle--1" aria-hidden="true">✦</span>
      <span className="mco-ingot-sparkle mco-ingot-sparkle--2" aria-hidden="true">✦</span>
      <span className="mco-ingot-sparkle mco-ingot-sparkle--3" aria-hidden="true">✦</span>
    </div>
  </div>
);

/**
 * Dimensional multi-layered 3D SVG God of Gamblers (賭神)
 * 100% original stylized casino legend design: black satin tuxedo, slicked-back glossy hair,
 * reflective dark sunglasses with gold glint, confident smirk, and flowing billowing coat tails.
 */
const GodOfGamblers3DFigure: React.FC<{ mini?: boolean }> = ({ mini = false }) => (
  <div className={`mco-figure-3d mco-dushen-3d ${mini ? 'mco-figure-3d--mini' : ''}`}>
    {/* Flowing Back Coat Layer (parallax depth behind torso) */}
    <div className="mco-dushen-coat-layer" aria-hidden="true">
      <svg viewBox="0 0 260 280" className="mco-coat-svg">
        <defs>
          <linearGradient id="ds-coat" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#262c3d" />
            <stop offset="50%" stopColor="#0f131d" />
            <stop offset="100%" stopColor="#05070c" />
          </linearGradient>
        </defs>
        <path
          d="M52 148 C18 184, 8 228, 16 276 L92 268 L168 268 L244 276 C252 228, 242 184, 208 148 Z"
          fill="url(#ds-coat)"
          stroke="#465375"
          strokeWidth="2"
        />
      </svg>
    </div>

    {/* Main Tuxedo Character Layer */}
    <svg
      viewBox="0 0 260 280"
      className="mco-character-svg mco-dushen-svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="ds-tux" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#283044" />
          <stop offset="45%" stopColor="#121622" />
          <stop offset="100%" stopColor="#06080e" />
        </linearGradient>
        <linearGradient id="ds-lapel" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#3e4963" />
          <stop offset="100%" stopColor="#121726" />
        </linearGradient>
        <radialGradient id="ds-skin" cx="45%" cy="36%" r="60%">
          <stop offset="0%" stopColor="#fbe3cb" />
          <stop offset="68%" stopColor="#e3b68e" />
          <stop offset="100%" stopColor="#b8845d" />
        </radialGradient>
        <linearGradient id="ds-hair" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#3a455e" />
          <stop offset="38%" stopColor="#111520" />
          <stop offset="100%" stopColor="#05070c" />
        </linearGradient>
        <linearGradient id="ds-shades" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#232c42" />
          <stop offset="48%" stopColor="#060911" />
          <stop offset="100%" stopColor="#1b263d" />
        </linearGradient>
        <filter id="ds-shadow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="10" stdDeviation="7" floodColor="#000000" floodOpacity="0.62" />
        </filter>
      </defs>

      <g filter="url(#ds-shadow)">
        {/* Tailored Black Tuxedo Shoulders & Torso */}
        <path
          d="M44 274 C46 200, 62 158, 102 148 L158 148 C198 158, 214 200, 216 274 Z"
          fill="url(#ds-tux)"
          stroke="#4c5978"
          strokeWidth="2.2"
        />
        {/* Crisp White Dress Shirt V */}
        <path d="M104 148 L156 148 L130 236 Z" fill="#f7f9fc" />
        {/* Satin Shawl Lapels */}
        <path d="M104 148 L84 166 L124 236 L130 236 Z" fill="url(#ds-lapel)" stroke="#63749a" strokeWidth="1.2" />
        <path d="M156 148 L176 166 L136 236 L130 236 Z" fill="url(#ds-lapel)" stroke="#63749a" strokeWidth="1.2" />
        {/* Gold-Trimmed Crimson Bow Tie */}
        <path d="M112 152 L130 160 L112 168 Z M148 152 L130 160 L148 168 Z" fill="#c91f2e" stroke="#f0c24b" strokeWidth="1.2" />
        <circle cx="130" cy="160" r="4.5" fill="#f0c24b" />
        {/* Silk Gold Pocket Square */}
        <path d="M168 190 L186 184 L184 196 L166 196 Z" fill="#f0c24b" />
        {/* Shirt Studs */}
        <circle cx="130" cy="184" r="2.6" fill="#181c28" />
        <circle cx="130" cy="202" r="2.6" fill="#181c28" />

        {/* Neck & Stylized Angular Jaw */}
        <rect x="117" y="128" width="26" height="26" rx="8" fill="#cb9a73" />
        <path
          d="M90 78 C90 48, 106 34, 130 34 C154 34, 170 48, 170 78 C170 108, 154 134, 130 138 C106 134, 90 108, 90 78 Z"
          fill="url(#ds-skin)"
          stroke="#9f6e49"
          strokeWidth="1.6"
        />

        {/* Sleek Slicked-Back Hair with Studio Rim-Light */}
        <path
          d="M84 82 C80 44, 98 20, 134 18 C166 16, 182 38, 176 80 C172 64, 162 52, 146 48 C128 44, 104 48, 92 64 Z"
          fill="url(#ds-hair)"
          stroke="#596b91"
          strokeWidth="1.5"
        />
        <path d="M104 34 Q134 26 162 40" stroke="#9db6e8" strokeWidth="2.4" fill="none" strokeLinecap="round" opacity="0.65" />
        <path d="M112 44 Q138 38 158 48" stroke="#c8daf8" strokeWidth="1.4" fill="none" strokeLinecap="round" opacity="0.45" />

        {/* Reflective Dark Sunglasses with Gold Rim */}
        <rect x="93" y="75" width="33" height="20" rx="6" fill="url(#ds-shades)" stroke="#f0c24b" strokeWidth="2" />
        <rect x="134" y="75" width="33" height="20" rx="6" fill="url(#ds-shades)" stroke="#f0c24b" strokeWidth="2" />
        <line x1="126" y1="82" x2="134" y2="82" stroke="#f0c24b" strokeWidth="2.4" />
        {/* Diagonal Sunglass Glints */}
        <path d="M98 92 L112 78 L118 78 L104 92 Z" fill="#fff3b0" opacity="0.65" />
        <path d="M139 92 L153 78 L159 78 L145 92 Z" fill="#fff3b0" opacity="0.65" />

        {/* Stylized Nose & Confident Cool Smirk */}
        <path d="M130 96 L127 108 L133 109" stroke="#a6724c" strokeWidth="2" fill="none" strokeLinecap="round" />
        <path
          d="M116 118 Q132 123 147 113"
          stroke="#6b3426"
          strokeWidth="2.8"
          fill="none"
          strokeLinecap="round"
        />
        <path d="M142 114 Q146 113 148 111" stroke="#fff8e8" strokeWidth="1.4" fill="none" strokeLinecap="round" opacity="0.8" />
      </g>
    </svg>
  </div>
);

/**
 * Dramatic 3D Character Celebration Overlay:
 * - 2x Win (Human): God of Wealth (財神) — "財神到！2倍！" (~2.0s)
 * - 3x Win (Human): God of Gamblers (賭神) + 3D camera-flying card burst — "賭神降臨！3倍！" (~2.8s)
 * - AI/Banker 2x/3x Win (when player didn't lose to banker 2x/3x): Compact side mini badge
 * - Losing to Banker 2x/3x: Brief dark vignette + low drum (NO character celebration)
 */
export const MultiplierCharacterOverlay: React.FC<MultiplierCharacterOverlayProps> = ({
  event,
  onComplete,
  onTableShake,
}) => {
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const [compact] = useState<boolean>(() => isCompactPerformanceMode());
  const [exiting, setExiting] = useState(false);

  const onCompleteRef = useRef(onComplete);
  const onTableShakeRef = useRef(onTableShake);
  const completedRef = useRef(false);

  useEffect(() => {
    onCompleteRef.current = onComplete;
    onTableShakeRef.current = onTableShake;
  }, [onComplete, onTableShake]);

  useEffect(() => {
    if (!event) return;
    completedRef.current = false;

    const finishOnce = () => {
      if (completedRef.current) return;
      completedRef.current = true;
      onCompleteRef.current();
    };

    const timers: number[] = [];

    // Trigger synchronized Web Audio API sound effects
    if (event.kind === 'god_of_wealth') {
      victorySoundManager.playGodOfWealthIntro(event.roundKey);
    } else if (event.kind === 'god_of_gamblers') {
      victorySoundManager.playGodOfGamblersIntro(event.roundKey);
    } else if (event.kind === 'banker_loss_vignette') {
      victorySoundManager.playBankerMultiplierLossDrum();
    }

    // Table shake synced with stamp/card burst impact
    if (!prefersReducedMotion) {
      if (event.kind === 'god_of_wealth') {
        timers.push(
          window.setTimeout(() => onTableShakeRef.current?.('normal'), 440)
        );
      } else if (event.kind === 'god_of_gamblers') {
        timers.push(
          window.setTimeout(() => onTableShakeRef.current?.('dramatic'), 1060)
        );
      }
    }

    const effectiveDuration = prefersReducedMotion
      ? Math.min(950, event.durationMs)
      : event.durationMs;

    const exitStart = Math.max(300, effectiveDuration - 320);
    timers.push(window.setTimeout(() => setExiting(true), exitStart));
    timers.push(window.setTimeout(finishOnce, effectiveDuration));

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      if (event.holdsSettlement) {
        victorySoundManager.stopCelebrationAudio();
      }
    };
  }, [event, prefersReducedMotion]);

  if (!event) return null;

  const handleTapToSkip = () => {
    if (!event.holdsSettlement || completedRef.current) return;
    completedRef.current = true;
    victorySoundManager.stopCelebrationAudio();
    onCompleteRef.current();
  };

  // 1. Losing to Banker 2x/3x -> Brief dark vignette + low drum ONLY (no character!)
  if (event.kind === 'banker_loss_vignette') {
    return (
      <div
        className={`mco-loss-vignette ${exiting ? 'mco-loss-vignette--exit' : ''}`}
        data-testid="banker-loss-vignette"
        aria-hidden="true"
      />
    );
  }

  // 2. AI / Opponent / Banker compact side mini badge (no full-screen takeover)
  if (event.kind === 'mini_ai_2x' || event.kind === 'mini_ai_3x') {
    const is3x = event.kind === 'mini_ai_3x';
    return (
      <div
        className={`mco-mini-badge ${
          is3x ? 'mco-mini-badge--3x' : 'mco-mini-badge--2x'
        } ${exiting ? 'mco-mini-badge--exit' : ''}`}
        data-testid="character-celebration-mini"
        role="status"
        aria-live="polite"
      >
        <div className="mco-mini-badge__figure">
          {is3x ? <GodOfGamblers3DFigure mini /> : <GodOfWealth3DFigure mini />}
        </div>
        <div className="mco-mini-badge__text">
          <span className="mco-mini-badge__name">{event.winnerName}</span>
          <strong className="mco-mini-badge__title">
            {is3x ? '賭神降臨 · 3倍' : '財神到 · 2倍'}
          </strong>
          <span className="mco-mini-badge__delta">
            {formatSignedMoney(event.delta)}
          </span>
        </div>
      </div>
    );
  }

  // 3. Human Player Full-Screen 2x God of Wealth (財神)
  if (event.kind === 'god_of_wealth') {
    return (
      <div
        className={`mco-overlay mco-overlay--wealth ${
          exiting ? 'mco-overlay--exit' : ''
        }`}
        role="dialog"
        aria-modal="false"
        aria-label="God of Wealth 2x Win Celebration"
        data-testid="character-celebration-2x"
        onClick={handleTapToSkip}
      >
        <div className="mco-backdrop mco-backdrop--wealth" aria-hidden="true" />
        {/* Parallax Back: Red & Gold Celestial Light Rays */}
        <div className="mco-rays mco-rays--wealth" aria-hidden="true" />

        {/* Parallax Front: Capped Canvas Gold Coin Rain */}
        <CharacterParticlesCanvas
          mode="wealth_rain"
          compact={compact}
          reducedMotion={prefersReducedMotion}
        />

        <div className="mco-scene mco-scene--wealth">
          <div className="mco-character-stage mco-character-stage--wealth">
            <GodOfWealth3DFigure />
          </div>

          <div
            className="mco-stamp mco-stamp--wealth"
            data-testid="character-stamp-2x"
          >
            <span className="mco-stamp__main">財神到！2倍！</span>
            <span className="mco-stamp__sub">
              {event.handLabel} · {formatSignedMoney(event.delta)}
            </span>
          </div>

          <span className="mco-skip-hint">Tap anywhere to skip</span>
        </div>
      </div>
    );
  }

  // 4. Human Player Full-Screen 3x God of Gamblers (賭神)
  return (
    <div
      className={`mco-overlay mco-overlay--gambler ${
        exiting ? 'mco-overlay--exit' : ''
      }`}
      role="dialog"
      aria-modal="false"
      aria-label="God of Gamblers 3x Win Celebration"
      data-testid="character-celebration-3x"
      onClick={handleTapToSkip}
    >
      <div className="mco-backdrop mco-backdrop--gambler" aria-hidden="true" />
      {/* Dramatic Overhead Spotlight Cone */}
      <div className="mco-spotlight-cone" aria-hidden="true" />
      {/* Expanding Golden Shockwave Ring on Card Burst */}
      <div className="mco-shockwave-ring" aria-hidden="true" />

      {/* Capped Canvas Golden Particle & Coin Explosion */}
      <CharacterParticlesCanvas
        mode="gambler_burst"
        compact={compact}
        reducedMotion={prefersReducedMotion}
      />

      <div className="mco-scene mco-scene--gambler">
        <div className="mco-character-stage mco-character-stage--gambler">
          <GodOfGamblers3DFigure />

          {/* 3D Playing Card Flicked Toward Camera -> Spins -> Grows -> Shatters */}
          {!prefersReducedMotion && (
            <div
              className="mco-flick-card"
              data-testid="gambler-flick-card"
              aria-hidden="true"
            >
              <div className="mco-flick-card__face">
                <span className="mco-flick-card__corner">A♠</span>
                <span className="mco-flick-card__center">♠</span>
                <span className="mco-flick-card__corner mco-flick-card__corner--bot">
                  A♠
                </span>
              </div>
            </div>
          )}
        </div>

        <div
          className="mco-stamp mco-stamp--gambler"
          data-testid="character-stamp-3x"
        >
          <span className="mco-stamp__main">賭神降臨！3倍！</span>
          <span className="mco-stamp__sub">
            {event.handLabel} · {formatSignedMoney(event.delta)}
          </span>
        </div>

        <span className="mco-skip-hint">Tap anywhere to skip</span>
      </div>
    </div>
  );
};
