import React, { useMemo, useState } from 'react';
import { formatMoney } from '../game/rules89';
import './BorrowRepayModal.css';

export const BORROW_MIN = 500;
export const BORROW_STEP = 500;
export const BORROW_MAX_DEBT = 5000;
export const BANKRUPT_RESET_CASH = 1000;
const BORROW_QUICK_AMOUNTS = [500, 1000, 2500, 5000] as const;

export interface BorrowRepayModalProps {
  initialTab: 'borrow' | 'repay';
  cash: number;
  debt: number;
  autoTriggered?: boolean;
  onConfirmBorrow: (amount: number) => void;
  onConfirmRepay: (amount: number, repayAll: boolean) => void;
  onClose: () => void;
}

export const BorrowRepayModal: React.FC<BorrowRepayModalProps> = ({
  initialTab,
  cash,
  debt,
  autoTriggered = false,
  onConfirmBorrow,
  onConfirmRepay,
  onClose,
}) => {
  const [tab, setTab] = useState<'borrow' | 'repay'>(initialTab);

  const remainingCap = Math.max(0, BORROW_MAX_DEBT - debt);
  const canBorrow = remainingCap >= BORROW_MIN;

  const [borrowAmount, setBorrowAmount] = useState<number>(() =>
    canBorrow ? Math.min(1000, remainingCap) : 0
  );

  const clampedBorrow = useMemo(() => {
    if (!canBorrow) return 0;
    const rounded = Math.round(borrowAmount / BORROW_STEP) * BORROW_STEP;
    return Math.max(BORROW_MIN, Math.min(remainingCap, rounded));
  }, [borrowAmount, canBorrow, remainingCap]);

  const maxRepayable = Math.max(0, Math.min(cash, debt));
  const maxStepRepay = Math.floor(maxRepayable / BORROW_STEP) * BORROW_STEP;
  const canRepayStep = maxStepRepay >= BORROW_STEP;
  const canRepayAny = maxRepayable > 0;

  const [repayAmount, setRepayAmount] = useState<number>(() =>
    canRepayStep ? Math.min(BORROW_STEP, maxStepRepay) : maxRepayable
  );
  const [repayAllSelected, setRepayAllSelected] = useState<boolean>(
    () => !canRepayStep && canRepayAny
  );

  const effectiveRepayAmount = useMemo(() => {
    if (!canRepayAny) return 0;
    if (repayAllSelected || !canRepayStep) return maxRepayable;
    const rounded = Math.round(repayAmount / BORROW_STEP) * BORROW_STEP;
    return Math.max(BORROW_STEP, Math.min(maxStepRepay, rounded));
  }, [canRepayAny, repayAllSelected, canRepayStep, maxRepayable, repayAmount, maxStepRepay]);

  const nextCashAfterBorrow = cash + clampedBorrow;
  const nextDebtAfterBorrow = debt + clampedBorrow;

  const nextCashAfterRepay = cash - effectiveRepayAmount;
  const nextDebtAfterRepay = Math.max(0, debt - effectiveRepayAmount);

  return (
    <div
      className="borrow-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="borrow-modal-title"
      data-testid="borrow-repay-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="borrow-modal">
        <div className="borrow-modal__header">
          <div>
            <h2 id="borrow-modal-title">
              {tab === 'borrow' ? '💰 Borrow Money · 借錢' : '💸 Repay Debt · 還錢'}
            </h2>
            <p className="borrow-modal__subtitle">
              <span>
                CASH <strong>{formatMoney(cash)}</strong>
              </span>
              {debt > 0 && (
                <>
                  {' · '}
                  <span className="borrow-debt-text">
                    DEBT <strong>{formatMoney(debt)}</strong>
                  </span>
                </>
              )}
              {' · No interest'}
            </p>
          </div>
          <button
            type="button"
            className="borrow-close-btn"
            onClick={onClose}
            aria-label="Close borrow panel"
          >
            ✕
          </button>
        </div>

        {autoTriggered && tab === 'borrow' && (
          <div className="borrow-auto-notice">
            Your cash dropped below the $5 minimum bet. Borrow chips between rounds to keep playing!
          </div>
        )}

        <div className="borrow-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            id="borrow-tab-btn"
            aria-selected={tab === 'borrow'}
            className={`borrow-tab ${tab === 'borrow' ? 'borrow-tab--active' : ''}`}
            onClick={() => setTab('borrow')}
          >
            Borrow · 借錢
          </button>
          <button
            type="button"
            role="tab"
            id="repay-tab-btn"
            aria-selected={tab === 'repay'}
            className={`borrow-tab ${tab === 'repay' ? 'borrow-tab--active' : ''}`}
            disabled={debt <= 0}
            onClick={() => setTab('repay')}
          >
            Repay · 還錢 {debt > 0 ? `(${formatMoney(debt)})` : ''}
          </button>
        </div>

        {tab === 'borrow' ? (
          <div className="borrow-panel-body">
            {!canBorrow ? (
              <div className="borrow-cap-reached">
                You have reached the {formatMoney(BORROW_MAX_DEBT)} debt cap. Repay some debt first to borrow more.
              </div>
            ) : (
              <>
                <div className="borrow-quick-grid" role="group" aria-label="Quick borrow amounts">
                  {BORROW_QUICK_AMOUNTS.map((amt) => {
                    const disabled = amt > remainingCap;
                    const selected = !disabled && clampedBorrow === amt;
                    return (
                      <button
                        key={amt}
                        id={`borrow-quick-${amt}`}
                        type="button"
                        className={`borrow-quick-btn ${
                          selected ? 'borrow-quick-btn--selected' : ''
                        }`}
                        disabled={disabled}
                        onClick={() => setBorrowAmount(amt)}
                      >
                        {formatMoney(amt)}
                      </button>
                    );
                  })}
                </div>

                <div className="borrow-slider-block">
                  <div className="borrow-slider-labels">
                    <span>Amount ($500 steps)</span>
                    <span className="borrow-cap-hint">
                      Max available: {formatMoney(remainingCap)} / {formatMoney(BORROW_MAX_DEBT)}
                    </span>
                  </div>
                  <input
                    id="borrow-amount-slider"
                    data-testid="borrow-amount-slider"
                    type="range"
                    min={BORROW_MIN}
                    max={remainingCap}
                    step={BORROW_STEP}
                    value={clampedBorrow}
                    onChange={(e) => setBorrowAmount(Number(e.target.value))}
                    className="borrow-slider"
                    aria-label="Borrow amount"
                  />
                  <div className="borrow-slider-bounds">
                    <span>{formatMoney(BORROW_MIN)}</span>
                    <strong>{formatMoney(clampedBorrow)}</strong>
                    <span>{formatMoney(remainingCap)}</span>
                  </div>
                </div>

                <div className="borrow-preview-box" data-testid="borrow-preview-text">
                  Borrow <strong>{formatMoney(clampedBorrow)}</strong> — your cash becomes{' '}
                  <strong className="borrow-preview-cash">{formatMoney(nextCashAfterBorrow)}</strong>
                  , your debt becomes{' '}
                  <strong className="borrow-debt-text">{formatMoney(nextDebtAfterBorrow)}</strong>
                </div>
              </>
            )}

            <div className="borrow-modal-actions">
              <button
                id="borrow-cancel-btn"
                type="button"
                className="btn-secondary borrow-action-btn"
                onClick={onClose}
              >
                Cancel
              </button>
              <button
                id="borrow-confirm-btn"
                type="button"
                className="btn-gold borrow-action-btn"
                disabled={!canBorrow || clampedBorrow < BORROW_MIN}
                onClick={() => onConfirmBorrow(clampedBorrow)}
              >
                Confirm
              </button>
            </div>
          </div>
        ) : (
          <div className="borrow-panel-body">
            {debt <= 0 ? (
              <div className="borrow-cap-reached">You have no debt. Clean slate!</div>
            ) : !canRepayAny ? (
              <div className="borrow-cap-reached">
                You need positive cash to repay your {formatMoney(debt)} debt. Winnings are never auto-deducted — come back whenever you&apos;re ready!
              </div>
            ) : (
              <>
                <div className="borrow-repay-top">
                  <span>Choose amount ($500 steps)</span>
                  <button
                    id="repay-all-btn"
                    type="button"
                    className={`borrow-quick-btn ${
                      repayAllSelected ? 'borrow-quick-btn--selected' : ''
                    }`}
                    onClick={() => {
                      setRepayAllSelected(true);
                      setRepayAmount(maxRepayable);
                    }}
                  >
                    Repay All ({formatMoney(maxRepayable)})
                  </button>
                </div>

                {canRepayStep && (
                  <div className="borrow-slider-block">
                    <input
                      id="repay-amount-slider"
                      data-testid="repay-amount-slider"
                      type="range"
                      min={BORROW_STEP}
                      max={maxStepRepay}
                      step={BORROW_STEP}
                      value={Math.min(maxStepRepay, Math.max(BORROW_STEP, repayAmount))}
                      onChange={(e) => {
                        setRepayAllSelected(false);
                        setRepayAmount(Number(e.target.value));
                      }}
                      className="borrow-slider"
                      aria-label="Repay amount"
                    />
                    <div className="borrow-slider-bounds">
                      <span>{formatMoney(BORROW_STEP)}</span>
                      <strong>{formatMoney(effectiveRepayAmount)}</strong>
                      <span>{formatMoney(maxStepRepay)}</span>
                    </div>
                  </div>
                )}

                <div className="borrow-preview-box" data-testid="repay-preview-text">
                  Repay <strong>{formatMoney(effectiveRepayAmount)}</strong> — your cash becomes{' '}
                  <strong className="borrow-preview-cash">{formatMoney(nextCashAfterRepay)}</strong>
                  , your debt becomes{' '}
                  <strong className="borrow-debt-text">{formatMoney(nextDebtAfterRepay)}</strong>
                </div>
              </>
            )}

            <div className="borrow-modal-actions">
              <button
                id="repay-cancel-btn"
                type="button"
                className="btn-secondary borrow-action-btn"
                onClick={onClose}
              >
                Cancel
              </button>
              <button
                id="repay-confirm-btn"
                type="button"
                className="btn-gold borrow-action-btn"
                disabled={!canRepayAny || effectiveRepayAmount <= 0}
                onClick={() => onConfirmRepay(effectiveRepayAmount, repayAllSelected || !canRepayStep)}
              >
                Confirm
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export interface BankruptGameOverModalProps {
  roundsPlayed: number;
  biggestWin: number;
  debt: number;
  onStartAgain: () => void;
}

export const BankruptGameOverModal: React.FC<BankruptGameOverModalProps> = ({
  roundsPlayed,
  biggestWin,
  debt,
  onStartAgain,
}) => {
  return (
    <div
      className="borrow-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bankrupt-gameover-title"
      data-testid="bankrupt-gameover-modal"
    >
      <div className="borrow-modal borrow-modal--gameover">
        <div className="gameover-hero">
          <span className="gameover-emoji" aria-hidden="true">
            🃏
          </span>
          <h2 id="bankrupt-gameover-title">Out of Chips — Good Run!</h2>
          <p className="gameover-subtitle">
            Your cash dropped below the minimum bet and your {formatMoney(BORROW_MAX_DEBT)} borrow
            cap is maxed out. Ready for a fresh stack?
          </p>
        </div>

        <div className="gameover-stats">
          <div className="gameover-stat-card">
            <span className="gameover-stat-label">Rounds Played</span>
            <strong className="gameover-stat-value">{roundsPlayed}</strong>
          </div>
          <div className="gameover-stat-card">
            <span className="gameover-stat-label">Biggest Win</span>
            <strong className="gameover-stat-value gameover-stat-value--win">
              {formatMoney(biggestWin)}
            </strong>
          </div>
          <div className="gameover-stat-card">
            <span className="gameover-stat-label">Final Debt</span>
            <strong className="gameover-stat-value borrow-debt-text">
              {formatMoney(debt)}
            </strong>
          </div>
        </div>

        <button
          id="bankrupt-start-again-btn"
          type="button"
          className="btn-gold gameover-restart-btn"
          onClick={onStartAgain}
        >
          Start Again ($1,000 Cash · $0 Debt)
        </button>
      </div>
    </div>
  );
};
