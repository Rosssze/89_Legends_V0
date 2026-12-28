import React, { useEffect, useState } from 'react';
import type { CardData, GameConfig, PlayerRole } from '../types/game';
import type { MultiplayerRoomState } from '../types/multiplayer';
import {
  BANKROLL_PRESETS,
  DEFAULT_STARTING_BANKROLL,
  MAX_STARTING_BANKROLL,
  MIN_STARTING_BANKROLL,
  STARTING_BANKROLL_STEP,
  clampStartingBankroll,
  formatMoney,
} from '../game/rules89';
import {
  ensureConnected,
  getClientId,
  getSocket,
} from '../network/socketClient';
import { soundEngine } from '../audio/soundEngine';
import { PlayingCard } from './PlayingCard';
import { RulesModal } from './RulesModal';
import { AudioControls } from './AudioControls';
import './WelcomeScreen.css';

const STARTING_BANKROLL_STORAGE_KEY = '89legends_starting_bankroll';

function saveStartingBankroll(amount: number): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STARTING_BANKROLL_STORAGE_KEY, String(amount));
    }
  } catch {
    // ignore storage errors
  }
}

interface WelcomeScreenProps {
  initialConfig: GameConfig;
  initialRoomCode: string;
  isMuted: boolean;
  onToggleMute: () => void;
  onStartSolo: (config: GameConfig) => void;
  onEnterOnlineRoom: (room: MultiplayerRoomState, playerId: string) => void;
}

const SHOWCASE_CARDS: CardData[] = [
  { id: 'showcase-8-spades', rank: '8', suit: 'spades', faceUp: true },
  { id: 'showcase-back', rank: 'A', suit: 'diamonds', faceUp: false },
  { id: 'showcase-9-hearts', rank: '9', suit: 'hearts', faceUp: true },
];

type ServerStatus = 'connecting' | 'connected' | 'offline';

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  initialConfig,
  initialRoomCode,
  isMuted,
  onToggleMute,
  onStartSolo,
  onEnterOnlineRoom,
}) => {
  const [mode, setMode] = useState<'online' | 'solo'>(
    initialRoomCode ? 'online' : 'online'
  );
  const [playerName, setPlayerName] = useState(initialConfig.playerName);
  const [totalPlayers, setTotalPlayers] = useState(initialConfig.totalPlayers);
  const [humanRole, setHumanRole] = useState<PlayerRole>(initialConfig.humanRole);
  const [startingBankroll, setStartingBankroll] = useState<number>(() =>
    clampStartingBankroll(initialConfig.startingBankroll ?? DEFAULT_STARTING_BANKROLL)
  );
  const [customBankrollDraft, setCustomBankrollDraft] = useState<string>(() =>
    String(
      clampStartingBankroll(initialConfig.startingBankroll ?? DEFAULT_STARTING_BANKROLL)
    )
  );
  const [rotateBanker, setRotateBanker] = useState<boolean>(
    initialConfig.rotateBanker ?? false
  );
  const [bankerRoundsPerPlayer, setBankerRoundsPerPlayer] = useState<number>(
    initialConfig.bankerRoundsPerPlayer ?? 3
  );
  const [roomCode, setRoomCode] = useState(initialRoomCode);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showRules, setShowRules] = useState(false);
  const [serverStatus, setServerStatus] = useState<ServerStatus>(() =>
    getSocket().connected ? 'connected' : 'connecting'
  );

  const handleSelectBankroll = (amount: number) => {
    const clamped = clampStartingBankroll(amount);
    setStartingBankroll(clamped);
    setCustomBankrollDraft(String(clamped));
    saveStartingBankroll(clamped);
  };

  // Pre-connect to the multiplayer server on mount so rooms open instantly
  useEffect(() => {
    const socket = getSocket();

    const onConnect = () => setServerStatus('connected');
    const onDisconnect = () => setServerStatus('connecting');
    const onError = () => setServerStatus('offline');

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onError);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onError);
    };
  }, []);

  const handleSoloSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clamped = clampStartingBankroll(startingBankroll);
    saveStartingBankroll(clamped);
    onStartSolo({
      playerName: playerName.trim() || 'Player 1',
      totalPlayers,
      humanRole,
      startingBankroll: clamped,
      rotateBanker,
      bankerRoundsPerPlayer,
    });
  };

  const handleCreateRoom = async () => {
    soundEngine.playButtonClick();
    setErrorMsg(null);
    setBusy(true);
    const clamped = clampStartingBankroll(startingBankroll);
    saveStartingBankroll(clamped);

    try {
      const socket = await ensureConnected(25000);
      const clientId = getClientId();

      const ackTimer = window.setTimeout(() => {
        setBusy(false);
        setErrorMsg('Server took too long to create the room. Please try again.');
      }, 10000);

      socket.emit(
        'create_room',
        {
          playerName: playerName.trim() || 'Host',
          clientId,
          startingBankroll: clamped,
          rotateBanker,
          bankerRoundsPerPlayer,
        },
        (res: {
          ok: boolean;
          playerId?: string;
          room?: MultiplayerRoomState;
          error?: string;
        }) => {
          window.clearTimeout(ackTimer);
          setBusy(false);
          const pid = res?.playerId || clientId;
          if (res?.ok && res.room) {
            onEnterOnlineRoom(res.room, pid);
          } else {
            setErrorMsg(res?.error || 'Could not create room.');
          }
        }
      );
    } catch (err) {
      setBusy(false);
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not reach the game server.'
      );
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = roomCode.trim().toUpperCase();
    if (!clean) {
      setErrorMsg('Please enter a 4-letter Room Code.');
      return;
    }

    soundEngine.playButtonClick();
    setErrorMsg(null);
    setBusy(true);

    try {
      const socket = await ensureConnected(25000);
      const clientId = getClientId();

      const ackTimer = window.setTimeout(() => {
        setBusy(false);
        setErrorMsg('Server took too long to join the room. Please try again.');
      }, 10000);

      socket.emit(
        'join_room',
        { code: clean, playerName: playerName.trim() || 'Player', clientId },
        (res: {
          ok: boolean;
          playerId?: string;
          room?: MultiplayerRoomState;
          error?: string;
        }) => {
          window.clearTimeout(ackTimer);
          setBusy(false);
          const pid = res?.playerId || clientId;
          if (res?.ok && res.room) {
            onEnterOnlineRoom(res.room, pid);
          } else {
            setErrorMsg(res?.error || `Room "${clean}" was not found.`);
          }
        }
      );
    } catch (err) {
      setBusy(false);
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not reach the game server.'
      );
    }
  };

  return (
    <main className="welcome-screen">
      {/* Top-right Audio Controls (SFX & Music) */}
      <div className="welcome-screen__top-bar">
        <AudioControls isMuted={isMuted} onToggleMute={onToggleMute} />
      </div>

      {/* Casino Table Framed Welcome Card */}
      <section className="welcome-panel" aria-labelledby="game-title">
        <div className="welcome-brand-hero">
          <div className="welcome-cards-fan" aria-hidden="true">
            {SHOWCASE_CARDS.map((card, index) => (
              <div
                key={card.id}
                className={`welcome-cards-fan__item welcome-cards-fan__item--${index}`}
              >
                <PlayingCard card={card} />
              </div>
            ))}
          </div>
          <img
            src="/logo-89-legends.png"
            alt="89 Legends logo"
            className="welcome-logo"
          />
        </div>

        <p className="welcome-panel__eyebrow">Classic 52-Card Casino Game</p>
        <h1 id="game-title" className="welcome-panel__title">
          89 Legends
        </h1>
        <p className="welcome-panel__subtitle">
          Wager $5–$500 per hand. Beat the Banker with Natural 8 or 9, draw a
          3rd card, or land Two Face Cards (雙公). 2-Card Pairs &amp; 2-Card
          Same Suit pay 2×; Trips &amp; 3-Card Same Suit pay 3×.
        </p>

        {/* Play Mode Switcher: Online Multiplayer vs Solo AI */}
        <div className="mode-tabs" role="tablist" aria-label="Game mode">
          <button
            id="mode-online-tab"
            type="button"
            role="tab"
            aria-selected={mode === 'online'}
            className={`mode-tabs__btn ${
              mode === 'online' ? 'mode-tabs__btn--active' : ''
            }`}
            onClick={() => {
              soundEngine.playButtonClick();
              setErrorMsg(null);
              setMode('online');
            }}
          >
            Play Online (Friends)
          </button>
          <button
            id="mode-solo-tab"
            type="button"
            role="tab"
            aria-selected={mode === 'solo'}
            className={`mode-tabs__btn ${
              mode === 'solo' ? 'mode-tabs__btn--active' : ''
            }`}
            onClick={() => {
              soundEngine.playButtonClick();
              setErrorMsg(null);
              setMode('solo');
            }}
          >
            Solo vs AI
          </button>
        </div>

        {/* Shared Name Field */}
        <div className="welcome-form__field" style={{ textAlign: 'left', marginBottom: 12 }}>
          <label htmlFor="player-name-input" className="welcome-form__label">
            Your Name
          </label>
          <input
            id="player-name-input"
            type="text"
            className="welcome-form__input"
            value={playerName}
            onChange={(e) => setPlayerName(e.target.value)}
            placeholder="Enter your name"
            maxLength={20}
            autoComplete="off"
          />
        </div>

        {/* Starting Bankroll Setting (開局本金) */}
        <div className="bankroll-picker" data-testid="starting-bankroll-picker">
          <div className="bankroll-picker__head">
            <label htmlFor="bankroll-custom-input" className="welcome-form__label">
              Starting Bankroll · 開局本金
            </label>
            <span
              className="bankroll-picker__value"
              data-testid="selected-bankroll-value"
            >
              {formatMoney(startingBankroll)}
            </span>
          </div>
          <p className="bankroll-picker__sub">
            {mode === 'online'
              ? 'Host sets starting cash for everyone in the room (locked once created).'
              : 'Applies equally to you, all AI players, and the banker.'}
          </p>

          <div
            className="bankroll-presets"
            role="group"
            aria-label="Starting bankroll presets"
          >
            {BANKROLL_PRESETS.map((preset) => {
              const active = startingBankroll === preset.amount;
              return (
                <button
                  key={preset.amount}
                  id={`bankroll-preset-${preset.amount}`}
                  data-testid={`bankroll-preset-${preset.amount}`}
                  type="button"
                  aria-pressed={active}
                  className={`bankroll-preset-btn ${
                    active ? 'bankroll-preset-btn--active' : ''
                  }`}
                  onClick={() => {
                    soundEngine.playChipClick();
                    handleSelectBankroll(preset.amount);
                  }}
                >
                  <span className="bankroll-preset-btn__amount">{preset.label}</span>
                  <span className="bankroll-preset-btn__desc">{preset.desc}</span>
                </button>
              );
            })}
          </div>

          <div className="bankroll-custom-row">
            <input
              id="bankroll-slider"
              data-testid="bankroll-slider"
              type="range"
              min={MIN_STARTING_BANKROLL}
              max={MAX_STARTING_BANKROLL}
              step={STARTING_BANKROLL_STEP}
              value={startingBankroll}
              onChange={(e) => handleSelectBankroll(Number(e.target.value))}
              className="bankroll-slider"
              aria-label="Custom starting bankroll slider ($100 to $50,000)"
            />
            <span className="bankroll-custom-input-wrap">
              <span>$</span>
              <input
                id="bankroll-custom-input"
                data-testid="bankroll-custom-input"
                type="number"
                min={MIN_STARTING_BANKROLL}
                max={MAX_STARTING_BANKROLL}
                step={STARTING_BANKROLL_STEP}
                value={customBankrollDraft}
                onChange={(e) => {
                  setCustomBankrollDraft(e.target.value);
                  const parsed = Number(e.target.value);
                  if (
                    Number.isFinite(parsed) &&
                    parsed >= MIN_STARTING_BANKROLL &&
                    parsed <= MAX_STARTING_BANKROLL
                  ) {
                    const clamped = clampStartingBankroll(parsed);
                    setStartingBankroll(clamped);
                    saveStartingBankroll(clamped);
                  }
                }}
                onBlur={() => {
                  const parsed = Number(customBankrollDraft);
                  handleSelectBankroll(
                    Number.isFinite(parsed) && customBankrollDraft.trim() !== ''
                      ? parsed
                      : startingBankroll
                  );
                }}
                className="bankroll-custom-input"
                aria-label="Custom starting bankroll amount"
              />
            </span>
          </div>

          {startingBankroll <= 500 && (
            <div
              className="bankroll-low-warning"
              role="note"
              data-testid="low-bankroll-warning"
            >
              ⚠ Starting with $500 or less — a 3x multiplier loss can end the game
              quickly! (開局本金 $500 或以下，輸 3 倍注碼可能會好快輸清！)
            </div>
          )}
        </div>

        {mode === 'online' ? (
          <div className="welcome-form">
            <div
              className={`server-status server-status--${serverStatus}`}
              data-testid="server-status"
            >
              {serverStatus === 'connected' && '● Online Server Ready'}
              {serverStatus === 'connecting' &&
                '◌ Connecting to game server… (free servers take ~20s to wake)'}
              {serverStatus === 'offline' &&
                '✕ Server unavailable — ensure Node Web Service (npm start) is running'}
            </div>

            <div className="welcome-form__row">
              <div className="welcome-form__field">
                <span className="welcome-form__label" id="online-banker-mode-label">
                  Banker Mode
                </span>
                <div
                  className="role-toggle"
                  role="group"
                  aria-labelledby="online-banker-mode-label"
                >
                  <button
                    id="online-banker-fixed-btn"
                    type="button"
                    className={`role-toggle__btn ${
                      !rotateBanker ? 'role-toggle__btn--active' : ''
                    }`}
                    onClick={() => setRotateBanker(false)}
                    aria-pressed={!rotateBanker}
                  >
                    Fixed
                  </button>
                  <button
                    id="online-banker-rotate-btn"
                    type="button"
                    className={`role-toggle__btn ${
                      rotateBanker ? 'role-toggle__btn--active' : ''
                    }`}
                    onClick={() => setRotateBanker(true)}
                    aria-pressed={rotateBanker}
                  >
                    Rotate 莊
                  </button>
                </div>
              </div>

              <div className="welcome-form__field">
                <span className="welcome-form__label" id="online-banker-rounds-label">
                  Rounds / Banker
                </span>
                <div
                  className="stepper"
                  role="group"
                  aria-labelledby="online-banker-rounds-label"
                >
                  <button
                    type="button"
                    className="stepper__btn"
                    disabled={!rotateBanker || bankerRoundsPerPlayer <= 1}
                    onClick={() =>
                      setBankerRoundsPerPlayer((n) => Math.max(1, n - 1))
                    }
                    aria-label="Decrease rounds per banker"
                  >
                    −
                  </button>
                  <span className="stepper__value">
                    {rotateBanker ? bankerRoundsPerPlayer : '—'}
                  </span>
                  <button
                    type="button"
                    className="stepper__btn"
                    disabled={!rotateBanker || bankerRoundsPerPlayer >= 10}
                    onClick={() =>
                      setBankerRoundsPerPlayer((n) => Math.min(10, n + 1))
                    }
                    aria-label="Increase rounds per banker"
                  >
                    +
                  </button>
                </div>
              </div>
            </div>

            <button
              id="create-room-btn"
              type="button"
              className="btn-gold welcome-form__submit"
              disabled={busy}
              onClick={handleCreateRoom}
            >
              {busy ? 'Connecting to server…' : 'Create Private Room'}
            </button>

            <div className="welcome-divider">
              <span>or join with Room Code</span>
            </div>

            <form className="join-row" onSubmit={handleJoinRoom}>
              <input
                id="room-code-input"
                type="text"
                className="welcome-form__input join-row__input"
                value={roomCode}
                onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                placeholder="CODE (e.g. 89KP)"
                maxLength={6}
                autoComplete="off"
              />
              <button
                id="join-room-btn"
                type="submit"
                className="btn-secondary join-row__btn"
                disabled={busy}
              >
                Join Room
              </button>
            </form>

            {errorMsg && (
              <p className="welcome-error" role="alert">
                {errorMsg}
              </p>
            )}
          </div>
        ) : (
          <form className="welcome-form" onSubmit={handleSoloSubmit}>
            <div className="welcome-form__row">
              {/* Number of Players (2–10) */}
              <div className="welcome-form__field">
                <span className="welcome-form__label" id="player-count-label">
                  Players (2–10)
                </span>
                <div
                  className="stepper"
                  role="group"
                  aria-labelledby="player-count-label"
                >
                  <button
                    id="decrease-players-btn"
                    type="button"
                    className="stepper__btn"
                    onClick={() => setTotalPlayers((n) => Math.max(2, n - 1))}
                    disabled={totalPlayers <= 2}
                    aria-label="Decrease players"
                  >
                    −
                  </button>
                  <span className="stepper__value" data-testid="player-count-value">
                    {totalPlayers}
                  </span>
                  <button
                    id="increase-players-btn"
                    type="button"
                    className="stepper__btn"
                    onClick={() => setTotalPlayers((n) => Math.min(10, n + 1))}
                    disabled={totalPlayers >= 10}
                    aria-label="Increase players"
                  >
                    +
                  </button>
                </div>
              </div>

              {/* Role Toggle (Player vs Banker) */}
              <div className="welcome-form__field">
                <span className="welcome-form__label" id="role-select-label">
                  Starting Role
                </span>
                <div
                  className="role-toggle"
                  role="group"
                  aria-labelledby="role-select-label"
                >
                  <button
                    id="role-player-btn"
                    type="button"
                    className={`role-toggle__btn ${
                      humanRole === 'player' ? 'role-toggle__btn--active' : ''
                    }`}
                    onClick={() => setHumanRole('player')}
                    aria-pressed={humanRole === 'player'}
                  >
                    Player
                  </button>
                  <button
                    id="role-banker-btn"
                    type="button"
                    className={`role-toggle__btn ${
                      humanRole === 'banker' ? 'role-toggle__btn--active' : ''
                    }`}
                    onClick={() => setHumanRole('banker')}
                    aria-pressed={humanRole === 'banker'}
                  >
                    Banker 莊
                  </button>
                </div>
              </div>
            </div>

            <div className="welcome-form__row">
              <div className="welcome-form__field">
                <span className="welcome-form__label" id="solo-banker-mode-label">
                  Banker Mode
                </span>
                <div
                  className="role-toggle"
                  role="group"
                  aria-labelledby="solo-banker-mode-label"
                >
                  <button
                    id="solo-banker-fixed-btn"
                    type="button"
                    className={`role-toggle__btn ${
                      !rotateBanker ? 'role-toggle__btn--active' : ''
                    }`}
                    onClick={() => setRotateBanker(false)}
                    aria-pressed={!rotateBanker}
                  >
                    Fixed
                  </button>
                  <button
                    id="solo-banker-rotate-btn"
                    data-testid="solo-banker-rotate-btn"
                    type="button"
                    className={`role-toggle__btn ${
                      rotateBanker ? 'role-toggle__btn--active' : ''
                    }`}
                    onClick={() => setRotateBanker(true)}
                    aria-pressed={rotateBanker}
                  >
                    Rotate 莊
                  </button>
                </div>
              </div>

              <div className="welcome-form__field">
                <span className="welcome-form__label" id="solo-banker-rounds-label">
                  Rounds / Banker
                </span>
                <div
                  className="stepper"
                  role="group"
                  aria-labelledby="solo-banker-rounds-label"
                >
                  <button
                    id="solo-decrease-banker-rounds-btn"
                    type="button"
                    className="stepper__btn"
                    disabled={!rotateBanker || bankerRoundsPerPlayer <= 1}
                    onClick={() =>
                      setBankerRoundsPerPlayer((n) => Math.max(1, n - 1))
                    }
                    aria-label="Decrease rounds per banker"
                  >
                    −
                  </button>
                  <span
                    className="stepper__value"
                    data-testid="solo-banker-rounds-value"
                  >
                    {rotateBanker ? bankerRoundsPerPlayer : '—'}
                  </span>
                  <button
                    id="solo-increase-banker-rounds-btn"
                    type="button"
                    className="stepper__btn"
                    disabled={!rotateBanker || bankerRoundsPerPlayer >= 10}
                    onClick={() =>
                      setBankerRoundsPerPlayer((n) => Math.min(10, n + 1))
                    }
                    aria-label="Increase rounds per banker"
                  >
                    +
                  </button>
                </div>
              </div>
            </div>

            <button
              id="start-game-btn"
              type="submit"
              className="btn-gold welcome-form__submit"
            >
              Start Game
            </button>
          </form>
        )}

        <div className="welcome-rules-bar">
          <button
            id="welcome-rules-btn"
            type="button"
            className="btn-table-control welcome-rules-btn"
            onClick={() => {
              soundEngine.playButtonClick();
              setShowRules(true);
            }}
          >
            <span aria-hidden="true">📖</span>
            <span>Game Rules · 遊戲規則 · 游戏规则</span>
          </button>
        </div>

        <footer className="welcome-copyright">
          © 2026 SCM. All rights reserved.
        </footer>
      </section>

      {showRules && <RulesModal onClose={() => setShowRules(false)} />}
    </main>
  );
};
