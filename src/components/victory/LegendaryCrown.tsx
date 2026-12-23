import React from 'react';

interface LegendaryCrownProps {
  settled?: boolean;
}

/**
 * Original metallic-gold SVG Legendary Crown with electric-blue and royal-purple
 * jewel accents for Level 3 Exceptional Victory.
 */
export const LegendaryCrown: React.FC<LegendaryCrownProps> = ({
  settled = false,
}) => {
  return (
    <div
      className={`vc-crown-wrap ${settled ? 'vc-crown-wrap--settled' : ''}`}
      data-testid="legendary-crown"
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 120 84"
        className="vc-crown-svg"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id="vcGoldGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#fff7cf" />
            <stop offset="32%" stopColor="#f4ca64" />
            <stop offset="68%" stopColor="#c99327" />
            <stop offset="100%" stopColor="#7a5310" />
          </linearGradient>
          <linearGradient id="vcGoldBand" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#ffe89e" />
            <stop offset="55%" stopColor="#d8a234" />
            <stop offset="100%" stopColor="#8d5f14" />
          </linearGradient>
          <radialGradient id="vcBlueGem" cx="35%" cy="30%" r="70%">
            <stop offset="0%" stopColor="#e8faff" />
            <stop offset="45%" stopColor="#38b6ff" />
            <stop offset="100%" stopColor="#0a3c8c" />
          </radialGradient>
          <radialGradient id="vcPurpleGem" cx="35%" cy="30%" r="70%">
            <stop offset="0%" stopColor="#f5e6ff" />
            <stop offset="45%" stopColor="#a45cff" />
            <stop offset="100%" stopColor="#4a168a" />
          </radialGradient>
        </defs>

        {/* Back Royal Purple Velvet Interior */}
        <path
          d="M20 62 L24 30 Q60 18 96 30 L100 62 Z"
          fill="#471880"
          stroke="#260c4a"
          strokeWidth="1.5"
        />

        {/* Metallic Gold 5-Point Crown Silhouette */}
        <path
          d="M16 64 L10 24 L35 42 L60 14 L85 42 L110 24 L104 64 Z"
          fill="url(#vcGoldGrad)"
          stroke="#6b440a"
          strokeWidth="2"
          strokeLinejoin="round"
        />

        {/* Crown Rim Band */}
        <rect
          x="15"
          y="58"
          width="90"
          height="14"
          rx="5"
          fill="url(#vcGoldBand)"
          stroke="#6b440a"
          strokeWidth="1.8"
        />

        {/* Tip Pearls / Orbs */}
        <circle cx="10" cy="22" r="5" fill="url(#vcGoldGrad)" stroke="#6b440a" strokeWidth="1.4" />
        <circle cx="60" cy="11" r="6.5" fill="url(#vcGoldGrad)" stroke="#6b440a" strokeWidth="1.5" />
        <circle cx="110" cy="22" r="5" fill="url(#vcGoldGrad)" stroke="#6b440a" strokeWidth="1.4" />

        {/* Center Electric-Blue Diamond Gem */}
        <polygon
          points="60,52 67,65 60,74 53,65"
          fill="url(#vcBlueGem)"
          stroke="#fff6d1"
          strokeWidth="1.3"
        />

        {/* Side Royal-Purple Jewels */}
        <circle cx="34" cy="65" r="4.3" fill="url(#vcPurpleGem)" stroke="#fff2c2" strokeWidth="1.1" />
        <circle cx="86" cy="65" r="4.3" fill="url(#vcPurpleGem)" stroke="#fff2c2" strokeWidth="1.1" />

        {/* Specular Highlight Glint */}
        <path
          d="M22 61 H98"
          stroke="rgba(255,255,255,0.65)"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
};
