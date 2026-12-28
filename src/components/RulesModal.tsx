import React, { useState } from 'react';
import './RulesModal.css';

interface RulesModalProps {
  onClose: () => void;
}

type RulesLang = 'en' | 'zh-Hant' | 'zh-Hans';

interface RulesCopy {
  title: string;
  goalLabel: string;
  goalText: string;
  valuesTitle: string;
  values: Array<{ card: string; pts: string }>;
  valuesNote: string;
  stepsTitle: string;
  steps: Array<{ title: string; body: string }>;
}

const RULES_CONTENT: Record<RulesLang, RulesCopy> = {
  en: {
    title: 'How to Play — 89 Legends',
    goalLabel: 'Goal',
    goalText:
      'Beat the Banker by getting a hand closer to 9 points, or land Two Face Cards (J/Q/K)!',
    valuesTitle: 'Card Points',
    values: [
      { card: 'A', pts: '1 pt' },
      { card: '2 – 9', pts: 'Face value' },
      { card: '10, J, Q, K', pts: '0 pts' },
    ],
    valuesNote:
      'Add your cards together and keep only the last digit (0–9). Example: 7 + 6 = 13 → 3 pts.',
    stepsTitle: 'Simple Steps',
    steps: [
      {
        title: '1. Place Bet ($5 – $500 · 15s)',
        body: 'Choose a bet from $5 to $500 within 15 seconds (your selected bet is locked automatically when time expires). The Banker deals once all players bet.',
      },
      {
        title: '2. Deal 2 Cards',
        body: 'Every player (2–10 seats) receives 2 cards.',
      },
      {
        title: '3. Instant 8 or 9 (Natural)',
        body: 'If a Player gets 8 or 9, they open immediately and wait. If the Banker gets 8 or 9, the Banker opens at once, nobody can draw a 3rd card, and everyone settles immediately!',
      },
      {
        title: '4. Two Face Cards (JJ, QQ, KK, JQ, JK, QK)',
        body: 'Two face cards beat every normal hand (only ties another Two Face). If the Banker gets Two Face Cards, everyone opens and settles immediately.',
      },
      {
        title: '5. Optional 3rd Card',
        body: 'Players who did not instant-open can Draw 1 more card or Stand. The Banker decides last, then everyone compares points.',
      },
      {
        title: '6. Multipliers — Win AND Lose',
        body: 'Pair or same suit pays 2x. Trips or three same suit pays 3x. This applies both ways: if the banker wins with a 2x/3x hand, you lose 2x/3x your bet. (Example: bet $25 and banker wins with 3x Suit → you lose $25 × 3 = $75. A pair inside 3 cards pays 1x; Tie = $0.)',
      },
    ],
  },
  'zh-Hant': {
    title: '遊戲規則 — 89 Legends',
    goalLabel: '目標',
    goalText:
      '點數大過莊家即贏（最接近 9 點最大），或者拎到「雙公」(兩張 J/Q/K) 直接贏！',
    valuesTitle: '牌面點數',
    values: [
      { card: 'A', pts: '1 點' },
      { card: '2 – 9', pts: '照牌面計' },
      { card: '10, J, Q, K', pts: '0 點' },
    ],
    valuesNote:
      '將手中牌點數相加，只取個位數（0–9 點）。例：7 + 6 = 13 → 計 3 點。',
    stepsTitle: '簡單玩法',
    steps: [
      {
        title: '1. 下注（$5 – $500 · 限時 15 秒）',
        body: '玩家需於 15 秒內下注 $5 至 $500（最高下注為現金 ⅓，避免負數；逾時會自動鎖定目前注碼）。所有玩家落注後莊家先可以開局派牌。',
      },
      {
        title: '2. 派兩張牌',
        body: '每局 2 至 10 人，每人派兩張牌。',
      },
      {
        title: '3. 兩張 8 點或 9 點（例牌）',
        body: '玩家拎到 8 或 9 點須即時開牌等莊家。若莊家拎到 8 或 9 點，莊家即時開牌，所有人唔可以摸第 3 張牌並即時結算！',
      },
      {
        title: '4. 雙公（JJ, QQ, KK, JQ, JK, QK）',
        body: '兩張公仔牌大過所有普通點數（只會同其他「雙公」打和）。若莊家拎到雙公，即時開牌結算，玩家唔可以補牌。',
      },
      {
        title: '5. 補第 3 張牌',
        body: '未開牌嘅玩家可自由選擇「補牌」或「唔要」。最後輪到莊家決定補唔補牌，然後一齊開牌比大小。',
      },
      {
        title: '6. 倍數規則 — 贏同輸都計',
        body: '一對或同花賠 2 倍；三條或三張同花賠 3 倍。贏同輸都適用：如果莊家拎到 2 倍／3 倍牌贏你，你都要輸 2 倍／3 倍注碼！（例：落注 $25，莊家 3 倍同花贏 → 你輸 $25 × 3 = $75；三張牌入面有一對只計 1 倍；打和 = $0。）',
      },
    ],
  },
  'zh-Hans': {
    title: '游戏规则 — 89 Legends',
    goalLabel: '目标',
    goalText:
      '点数大于庄家即赢（最接近 9 点最大），或者拿到“双公”（两张 J/Q/K）直接赢！',
    valuesTitle: '牌面点数',
    values: [
      { card: 'A', pts: '1 点' },
      { card: '2 – 9', pts: '按牌面计' },
      { card: '10, J, Q, K', pts: '0 点' },
    ],
    valuesNote:
      '将手牌点数相加，只取个位数（0–9 点）。例：7 + 6 = 13 → 计 3 点。',
    stepsTitle: '简单玩法',
    steps: [
      {
        title: '1. 下注（$5 – $500 · 限时 15 秒）',
        body: '玩家需在 15 秒内下注 $5 至 $500（最高下注为现金 ⅓，避免负数；超时自动锁定当前注码）。所有玩家下注后庄家才能发牌。',
      },
      {
        title: '2. 发两张牌',
        body: '每局 2 至 10 人，每人发两张牌。',
      },
      {
        title: '3. 两张 8 点或 9 点（例牌）',
        body: '玩家拿到 8 或 9 点需立即亮牌等待庄家。若庄家拿到 8 或 9 点，庄家立即亮牌，所有人不能要第 3 张牌并立刻结算！',
      },
      {
        title: '4. 双公（JJ, QQ, KK, JQ, JK, QK）',
        body: '两张人头牌大于所有普通点数（仅与另一副“双公”打平）。若庄家拿到双公，立即亮牌结算，玩家不能补牌。',
      },
      {
        title: '5. 补第 3 张牌',
        body: '未亮牌的玩家可选择“要牌”或“不要”。最后轮到庄家决定是否要牌，然后一起亮牌比大小。',
      },
      {
        title: '6. 倍数规则 — 赢和输都算',
        body: '对子或同花赔 2 倍；三条或三张同花赔 3 倍。赢和输双向适用：如果庄家拿到 2 倍／3 倍牌赢你，你也要输 2 倍／3 倍注码！（例：下注 $25，庄家 3 倍同花赢 → 你输 $25 × 3 = $75；三张牌里含对子只计 1 倍；平局 = $0。）',
      },
    ],
  },
};

export const RulesModal: React.FC<RulesModalProps> = ({ onClose }) => {
  const [lang, setLang] = useState<RulesLang>('en');
  const copy = RULES_CONTENT[lang];

  return (
    <div
      className="rules-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rules-modal-title"
      onClick={onClose}
    >
      <div className="rules-modal" onClick={(e) => e.stopPropagation()}>
        <div className="rules-modal__header">
          <h2 id="rules-modal-title" className="rules-modal__title">
            {copy.title}
          </h2>
          <button
            id="close-rules-btn"
            type="button"
            className="rules-modal__close"
            onClick={onClose}
            aria-label="Close rules"
          >
            ✕
          </button>
        </div>

        {/* Language Switcher: English / 繁體中文 / 简体中文 */}
        <div className="rules-lang-tabs" role="tablist" aria-label="Rule language">
          <button
            id="rules-lang-en"
            type="button"
            role="tab"
            aria-selected={lang === 'en'}
            className={`rules-lang-btn ${lang === 'en' ? 'rules-lang-btn--active' : ''}`}
            onClick={() => setLang('en')}
          >
            English
          </button>
          <button
            id="rules-lang-hant"
            type="button"
            role="tab"
            aria-selected={lang === 'zh-Hant'}
            className={`rules-lang-btn ${
              lang === 'zh-Hant' ? 'rules-lang-btn--active' : ''
            }`}
            onClick={() => setLang('zh-Hant')}
          >
            繁體中文
          </button>
          <button
            id="rules-lang-hans"
            type="button"
            role="tab"
            aria-selected={lang === 'zh-Hans'}
            className={`rules-lang-btn ${
              lang === 'zh-Hans' ? 'rules-lang-btn--active' : ''
            }`}
            onClick={() => setLang('zh-Hans')}
          >
            简体中文
          </button>
        </div>

        {/* Quick Goal Banner */}
        <div className="rules-goal-box">
          <span className="rules-goal-badge">{copy.goalLabel}</span>
          <p className="rules-goal-text">{copy.goalText}</p>
        </div>

        {/* Card Values Cheat Sheet */}
        <h3 className="rules-section-title">{copy.valuesTitle}</h3>
        <div className="rules-values-grid">
          {copy.values.map((v) => (
            <div key={v.card} className="rules-value-chip">
              <span className="rules-value-chip__card">{v.card}</span>
              <span className="rules-value-chip__pts">{v.pts}</span>
            </div>
          ))}
        </div>
        <p className="rules-values-note">{copy.valuesNote}</p>

        {/* Simplified Step-by-Step Rules */}
        <h3 className="rules-section-title">{copy.stepsTitle}</h3>
        <ol className="rules-list">
          {copy.steps.map((step) => (
            <li key={step.title}>
              <strong>{step.title}:</strong> {step.body}
            </li>
          ))}
        </ol>

        <p className="rules-modal__copyright">
          © 2026 SCM. All rights reserved.
        </p>
      </div>
    </div>
  );
};
