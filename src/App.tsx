import { useState } from 'react';
import type { GameConfig } from './types/game';
import type { MultiplayerRoomState } from './types/multiplayer';
import { soundEngine } from './audio/soundEngine';
import { victorySoundManager } from './audio/victorySoundManager';
import { WelcomeScreen } from './components/WelcomeScreen';
import { GameTable } from './components/GameTable';
import { OnlineRoom } from './components/OnlineRoom';

import {
  DEFAULT_STARTING_BANKROLL,
  clampStartingBankroll,
} from './game/rules89';

const STARTING_BANKROLL_STORAGE_KEY = '89legends_starting_bankroll';

function readSavedStartingBankroll(): number {
  if (typeof window === 'undefined') return DEFAULT_STARTING_BANKROLL;
  try {
    const raw = window.localStorage.getItem(STARTING_BANKROLL_STORAGE_KEY);
    if (!raw) return DEFAULT_STARTING_BANKROLL;
    return clampStartingBankroll(Number(raw));
  } catch {
    return DEFAULT_STARTING_BANKROLL;
  }
}

const DEFAULT_CONFIG: GameConfig = {
  playerName: 'Player 1',
  totalPlayers: 4,
  humanRole: 'player',
  startingBankroll: DEFAULT_STARTING_BANKROLL,
};

function readInitialRoomCodeFromUrl(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  return (params.get('room') || '').trim().toUpperCase().slice(0, 6);
}

export function App() {
  const [view, setView] = useState<'welcome' | 'solo' | 'online'>('welcome');
  const [config, setConfig] = useState<GameConfig>(() => ({
    ...DEFAULT_CONFIG,
    startingBankroll: readSavedStartingBankroll(),
  }));
  const [initialRoomCode] = useState<string>(() => readInitialRoomCodeFromUrl());
  const [onlineSession, setOnlineSession] = useState<{
    room: MultiplayerRoomState;
    socketId: string;
  } | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [throwEffectsEnabled, setThrowEffectsEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      return window.localStorage.getItem('89legends_throw_fx') !== 'off';
    } catch {
      return true;
    }
  });

  const handleToggleThrowEffects = () => {
    setThrowEffectsEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('89legends_throw_fx', next ? 'on' : 'off');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const handleToggleMute = () => {
    setIsMuted((prev) => {
      const next = !prev;
      soundEngine.setMuted(next);
      victorySoundManager.setMasterMuted(next);
      if (!next) {
        soundEngine.playButtonClick();
      }
      return next;
    });
  };

  const handleStartSolo = (nextConfig: GameConfig) => {
    setConfig(nextConfig);
    soundEngine.playButtonClick();
    setView('solo');
  };

  const handleEnterOnlineRoom = (
    room: MultiplayerRoomState,
    socketId: string
  ) => {
    setOnlineSession({ room, socketId });
    setView('online');
  };

  const handleReturnToWelcome = () => {
    setOnlineSession(null);
    setView('welcome');
  };

  if (view === 'online' && onlineSession) {
    return (
      <OnlineRoom
        initialRoom={onlineSession.room}
        mySocketId={onlineSession.socketId}
        isMuted={isMuted}
        onToggleMute={handleToggleMute}
        throwEffectsEnabled={throwEffectsEnabled}
        onToggleThrowEffects={handleToggleThrowEffects}
        onLeaveRoom={handleReturnToWelcome}
      />
    );
  }

  if (view === 'solo') {
    return (
      <GameTable
        config={config}
        isMuted={isMuted}
        onToggleMute={handleToggleMute}
        throwEffectsEnabled={throwEffectsEnabled}
        onToggleThrowEffects={handleToggleThrowEffects}
        onReturnToWelcome={handleReturnToWelcome}
      />
    );
  }

  return (
    <WelcomeScreen
      initialConfig={config}
      initialRoomCode={initialRoomCode}
      isMuted={isMuted}
      onToggleMute={handleToggleMute}
      onStartSolo={handleStartSolo}
      onEnterOnlineRoom={handleEnterOnlineRoom}
    />
  );
}

export default App;
