import React, { useEffect, useRef, useState } from 'react';
import { soundEngine } from '../audio/soundEngine';
import {
  victorySoundManager,
  type AudioSettings,
} from '../audio/victorySoundManager';
import './AudioControls.css';

interface AudioControlsProps {
  isMuted: boolean;
  onToggleMute: () => void;
  throwEffectsEnabled?: boolean;
  onToggleThrowEffects?: () => void;
  onPreviewVictory?: (level: 1 | 2 | 3) => void;
  onPreviewCharacter?: (multiplier: 2 | 3) => void;
  onOpenChange?: (open: boolean) => void;
}

/**
 * Compact header audio button + popover providing separate Sound Effects (SFX),
 * Background Music, and Throw Effects toggles while preserving master Mute.
 */
export const AudioControls: React.FC<AudioControlsProps> = ({
  isMuted,
  onToggleMute,
  throwEffectsEnabled = true,
  onToggleThrowEffects,
  onPreviewVictory,
  onPreviewCharacter,
  onOpenChange,
}) => {
  const [open, setOpen] = useState(false);
  const [audio, setAudio] = useState<AudioSettings>(() =>
    victorySoundManager.getSettings()
  );
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    onOpenChange?.(open);
  }, [open, onOpenChange]);

  useEffect(() => {
    return victorySoundManager.subscribe(setAudio);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', onOutside);
    return () => window.removeEventListener('pointerdown', onOutside);
  }, [open]);

  const effectiveMuted = isMuted || (!audio.sfxEnabled && !audio.musicEnabled);

  return (
    <div className="audio-ctrl" ref={wrapRef}>
      <button
        id="mute-toggle-btn"
        type="button"
        className="btn-table-control"
        onClick={() => {
          victorySoundManager.markUserGesture();
          setOpen((v) => !v);
        }}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Audio settings (SFX and Music)"
      >
        <span aria-hidden="true">{effectiveMuted ? '🔇' : '🔊'}</span>
        <span className="btn-label">{effectiveMuted ? 'Muted' : 'Audio'}</span>
      </button>

      {open && (
        <div
          className="audio-popover"
          role="dialog"
          aria-label="Audio Controls"
          data-testid="audio-popover"
        >
          <div className="audio-popover__head">
            <span>Audio Settings</span>
            <button
              id="master-mute-btn"
              type="button"
              className="audio-pill-btn"
              onClick={onToggleMute}
              aria-pressed={isMuted}
            >
              {isMuted ? 'Unmute All' : 'Mute All'}
            </button>
          </div>

          <div className="audio-row">
            <label className="audio-row__label" htmlFor="sfx-volume-slider">
              <span>Sound Effects</span>
              <button
                id="sfx-toggle-btn"
                type="button"
                className={`audio-toggle ${
                  audio.sfxEnabled && !isMuted ? 'audio-toggle--on' : ''
                }`}
                onClick={() => {
                  const next = !audio.sfxEnabled;
                  victorySoundManager.setSfxEnabled(next);
                  soundEngine.setMuted(isMuted || !next);
                  if (next && !isMuted) soundEngine.playButtonClick();
                }}
              >
                {audio.sfxEnabled && !isMuted ? 'ON' : 'OFF'}
              </button>
            </label>
            <input
              id="sfx-volume-slider"
              type="range"
              min={0}
              max={100}
              value={Math.round(audio.sfxVolume * 100)}
              disabled={isMuted || !audio.sfxEnabled}
              onChange={(e) =>
                victorySoundManager.setSfxVolume(Number(e.target.value) / 100)
              }
              className="audio-slider"
            />
          </div>

          <div className="audio-row">
            <label className="audio-row__label" htmlFor="music-volume-slider">
              <span>Lounge Music</span>
              <button
                id="music-toggle-btn"
                type="button"
                className={`audio-toggle ${
                  audio.musicEnabled && !isMuted ? 'audio-toggle--on' : ''
                }`}
                onClick={() =>
                  victorySoundManager.setMusicEnabled(!audio.musicEnabled)
                }
              >
                {audio.musicEnabled && !isMuted ? 'ON' : 'OFF'}
              </button>
            </label>
            <input
              id="music-volume-slider"
              type="range"
              min={0}
              max={100}
              value={Math.round(audio.musicVolume * 100)}
              disabled={isMuted || !audio.musicEnabled}
              onChange={(e) =>
                victorySoundManager.setMusicVolume(Number(e.target.value) / 100)
              }
              className="audio-slider"
            />
          </div>

          {onToggleThrowEffects && (
            <div className="audio-row">
              <div className="audio-row__label">
                <span>Throw Effects</span>
                <button
                  id="throw-effects-toggle-btn"
                  data-testid="throw-effects-toggle-btn"
                  type="button"
                  className={`audio-toggle ${
                    throwEffectsEnabled ? 'audio-toggle--on' : ''
                  }`}
                  aria-pressed={throwEffectsEnabled}
                  onClick={() => {
                    onToggleThrowEffects();
                    if (!isMuted) soundEngine.playButtonClick();
                  }}
                >
                  {throwEffectsEnabled ? 'ON' : 'OFF'}
                </button>
              </div>
            </div>
          )}

          {onPreviewVictory && (
            <div className="audio-preview-row">
              <span className="audio-preview-label">Preview Victory</span>
              <div className="audio-preview-btns">
                {([1, 2, 3] as const).map((lvl) => (
                  <button
                    key={lvl}
                    id={`preview-victory-l${lvl}`}
                    type="button"
                    className="audio-pill-btn"
                    onClick={() => {
                      victorySoundManager.markUserGesture();
                      setOpen(false);
                      onPreviewVictory(lvl);
                    }}
                  >
                    L{lvl}
                  </button>
                ))}
              </div>
            </div>
          )}

          {onPreviewCharacter && (
            <div className="audio-preview-row">
              <span className="audio-preview-label">3D Character FX</span>
              <div className="audio-preview-btns">
                <button
                  id="preview-char-2x"
                  data-testid="preview-char-2x"
                  type="button"
                  className="audio-pill-btn"
                  onClick={() => {
                    victorySoundManager.markUserGesture();
                    setOpen(false);
                    onPreviewCharacter(2);
                  }}
                >
                  財神 2×
                </button>
                <button
                  id="preview-char-3x"
                  data-testid="preview-char-3x"
                  type="button"
                  className="audio-pill-btn"
                  onClick={() => {
                    victorySoundManager.markUserGesture();
                    setOpen(false);
                    onPreviewCharacter(3);
                  }}
                >
                  賭神 3×
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
