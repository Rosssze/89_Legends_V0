import React, { useEffect, useRef, useState } from 'react';
import { soundEngine } from '../audio/soundEngine';
import './BankerRotationControl.css';

interface BankerRotationControlProps {
  rotateBanker: boolean;
  roundsPerPlayer: number;
  currentBankerRound: number;
  currentBankerName: string;
  canEdit: boolean;
  onChange: (enabled: boolean, roundsPerPlayer: number) => void;
  onOpenChange?: (open: boolean) => void;
}

/**
 * Compact header button + popover allowing players (Solo) or the Host (Online)
 * to toggle Banker Rotation ON/OFF and adjust rounds per Banker (1–10) at any time.
 */
export const BankerRotationControl: React.FC<BankerRotationControlProps> = ({
  rotateBanker,
  roundsPerPlayer,
  currentBankerRound,
  currentBankerName,
  canEdit,
  onChange,
  onOpenChange,
}) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    onOpenChange?.(open);
  }, [open, onOpenChange]);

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

  return (
    <div className="banker-ctrl" ref={wrapRef}>
      <button
        id="banker-rotation-btn"
        data-testid="banker-rotation-btn"
        type="button"
        className={`btn-table-control ${
          rotateBanker ? 'banker-ctrl__btn--active' : ''
        }`}
        onClick={() => {
          soundEngine.playButtonClick();
          setOpen((v) => !v);
        }}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Banker rotation settings"
        title="Configure Banker rotation and rounds per player"
      >
        <span aria-hidden="true">莊</span>
        <span className="btn-label">
          {rotateBanker
            ? `Rotate ${Math.min(currentBankerRound, roundsPerPlayer)}/${roundsPerPlayer}`
            : 'Banker'}
        </span>
      </button>

      {open && (
        <div
          className="banker-popover"
          role="dialog"
          aria-label="Banker Rotation Settings"
          data-testid="banker-rotation-popover"
        >
          <div className="banker-popover__head">
            <span>Banker Rotation</span>
            {rotateBanker && (
              <span className="banker-popover__badge">
                {Math.min(currentBankerRound, roundsPerPlayer)}/{roundsPerPlayer}
              </span>
            )}
          </div>

          <div className="banker-popover__current">
            Current Banker: <strong>{currentBankerName}</strong>
          </div>

          <div className="banker-popover__row">
            <span className="banker-popover__label">Rotate Each Player</span>
            <button
              id="toggle-rotate-banker-btn"
              data-testid="toggle-rotate-banker-btn"
              type="button"
              disabled={!canEdit}
              className={`audio-toggle ${rotateBanker ? 'audio-toggle--on' : ''}`}
              aria-pressed={rotateBanker}
              onClick={() => {
                soundEngine.playButtonClick();
                onChange(!rotateBanker, roundsPerPlayer);
              }}
            >
              {rotateBanker ? 'ON' : 'OFF'}
            </button>
          </div>

          <div className="banker-popover__row">
            <span className="banker-popover__label">Rounds / Banker</span>
            <div className="banker-stepper">
              <button
                id="decrease-banker-rounds-btn"
                data-testid="decrease-banker-rounds-btn"
                type="button"
                className="banker-stepper__btn"
                disabled={!canEdit || !rotateBanker || roundsPerPlayer <= 1}
                onClick={() => {
                  soundEngine.playButtonClick();
                  onChange(rotateBanker, Math.max(1, roundsPerPlayer - 1));
                }}
                aria-label="Decrease rounds per banker"
              >
                −
              </button>
              <span
                className="banker-stepper__value"
                data-testid="banker-rounds-value"
              >
                {roundsPerPlayer}
              </span>
              <button
                id="increase-banker-rounds-btn"
                data-testid="increase-banker-rounds-btn"
                type="button"
                className="banker-stepper__btn"
                disabled={!canEdit || !rotateBanker || roundsPerPlayer >= 10}
                onClick={() => {
                  soundEngine.playButtonClick();
                  onChange(rotateBanker, Math.min(10, roundsPerPlayer + 1));
                }}
                aria-label="Increase rounds per banker"
              >
                +
              </button>
            </div>
          </div>

          {!canEdit && (
            <p className="banker-popover__note">
              Only the Room Host can change Banker rotation.
            </p>
          )}
        </div>
      )}
    </div>
  );
};
