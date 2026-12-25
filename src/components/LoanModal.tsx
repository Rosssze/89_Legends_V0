import React, { useMemo, useState } from 'react';
import type { LoanRecord, LoanRequest, Player } from '../types/game';
import './LoanModal.css';

export interface LoanModalProps {
  myId: string;
  myName: string;
  myScore: number;
  players: Player[];
  loans: LoanRecord[];
  loanRequests?: LoanRequest[];
  canTransact: boolean;
  onBorrow: (lenderId: string, amount: number) => void;
  onRepay: (loanId: string, amount?: number) => void;
  onRespondRequest?: (requestId: string, approve: boolean) => void;
  onClose: () => void;
}

export const LoanModal: React.FC<LoanModalProps> = ({
  myId,
  myScore,
  players,
  loans,
  loanRequests = [],
  canTransact,
  onBorrow,
  onRepay,
  onRespondRequest,
  onClose,
}) => {
  const eligibleLenders = useMemo(
    () =>
      players
        .filter((p) => p.id !== myId && p.score >= 5)
        .sort(
          (a, b) =>
            Number(b.role === 'banker') - Number(a.role === 'banker') ||
            b.score - a.score
        ),
    [players, myId],
  );

  const [selectedLenderId, setSelectedLenderId] = useState<string>('');
  const effectiveLenderId = eligibleLenders.some((l) => l.id === selectedLenderId)
    ? selectedLenderId
    : (eligibleLenders[0]?.id ?? '');

  const selectedLender = eligibleLenders.find((l) => l.id === effectiveLenderId) ?? null;
  const maxBorrowFromLender = selectedLender
    ? Math.floor(selectedLender.score / 5) * 5
    : 0;

  const coverNegativeAmount =
    myScore < 0 ? Math.max(5, Math.ceil(Math.abs(myScore) / 5) * 5) : 100;

  const [borrowAmount, setBorrowAmount] = useState<number>(() =>
    Math.min(
      Math.max(5, coverNegativeAmount),
      maxBorrowFromLender > 0 ? maxBorrowFromLender : 1000,
    ),
  );

  const clampedBorrowAmount = useMemo(() => {
    if (maxBorrowFromLender < 5) return 0;
    const rounded = Math.round(borrowAmount / 5) * 5;
    return Math.max(5, Math.min(maxBorrowFromLender, rounded));
  }, [borrowAmount, maxBorrowFromLender]);

  const myDebts = useMemo(
    () => loans.filter((l) => l.borrowerId === myId && l.remaining > 0),
    [loans, myId],
  );

  const owedToMe = useMemo(
    () => loans.filter((l) => l.lenderId === myId && l.remaining > 0),
    [loans, myId],
  );

  const otherLoans = useMemo(
    () => loans.filter((l) => l.borrowerId !== myId && l.lenderId !== myId && l.remaining > 0),
    [loans, myId],
  );

  const totalDebt = useMemo(
    () => myDebts.reduce((sum, l) => sum + l.remaining, 0),
    [myDebts],
  );

  const totalOwedToMe = useMemo(
    () => owedToMe.reduce((sum, l) => sum + l.remaining, 0),
    [owedToMe],
  );

  const incomingRequests = useMemo(
    () => loanRequests.filter((r) => r.lenderId === myId),
    [loanRequests, myId],
  );

  const outgoingRequests = useMemo(
    () => loanRequests.filter((r) => r.borrowerId === myId),
    [loanRequests, myId],
  );

  const pendingToSelectedLender = outgoingRequests.find(
    (r) => r.lenderId === effectiveLenderId,
  );

  const quickAmounts = [50, 100, 250, 500];

  const handleBorrowSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canTransact || myScore >= 0 || !selectedLender || clampedBorrowAmount < 5) return;
    onBorrow(selectedLender.id, clampedBorrowAmount);
  };

  return (
    <div
      className="loan-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="loan-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="loan-modal">
        <div className="loan-modal-header">
          <div>
            <h2 id="loan-modal-title">💳 IOU &amp; Loan Ledger</h2>
            <p className="loan-modal-subtitle">
              Your Cash:{' '}
              <span className={myScore < 0 ? 'cash-negative' : 'cash-positive'}>
                {myScore < 0 ? `-$${Math.abs(myScore).toLocaleString()}` : `$${myScore.toLocaleString()}`}
              </span>
              {totalDebt > 0 && (
                <span className="loan-summary-pill debt">
                  Owe ${totalDebt.toLocaleString()}
                </span>
              )}
              {totalOwedToMe > 0 && (
                <span className="loan-summary-pill credit">
                  Owed +${totalOwedToMe.toLocaleString()}
                </span>
              )}
            </p>
          </div>
          <button
            type="button"
            className="loan-close-btn"
            onClick={onClose}
            aria-label="Close loan ledger"
          >
            ✕
          </button>
        </div>

        {!canTransact && (
          <div className="loan-phase-notice">
            ⏳ Borrowing and repayments are available between rounds (Betting or Showdown).
          </div>
        )}

        <div className="loan-modal-body">
          {/* Incoming Loan Requests (Lender Consent) */}
          {incomingRequests.length > 0 && (
            <section className="loan-section loan-section--requests">
              <div className="loan-section-head">
                <h3>🔔 Loan Requests for You</h3>
                <span className="loan-count">{incomingRequests.length}</span>
              </div>
              <ul className="loan-list">
                {incomingRequests.map((req) => (
                  <li key={req.id} className="loan-item loan-item--request">
                    <div className="loan-item-info">
                      <strong>{req.borrowerName} asks to borrow</strong>
                      <span className="loan-item-meta">
                        Amount: <b>${req.amount.toLocaleString()}</b>
                      </span>
                    </div>
                    <div className="loan-request-actions">
                      <button
                        type="button"
                        className="loan-approve-btn"
                        disabled={myScore < req.amount}
                        onClick={() => onRespondRequest?.(req.id, true)}
                      >
                        ✓ Approve
                      </button>
                      <button
                        type="button"
                        className="loan-decline-btn"
                        onClick={() => onRespondRequest?.(req.id, false)}
                      >
                        ✕ Decline
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Borrow Section — available when player cash is negative */}
          <section className="loan-section">
            <div className="loan-section-head">
              <h3>Borrow Money</h3>
              <span className="loan-badge">
                {myScore < 0 ? 'Negative Cash — Eligible' : 'Available when cash < $0'}
              </span>
            </div>

            {myScore >= 0 ? (
              <p className="loan-empty-note">
                You currently have positive cash. Borrowing unlocks automatically if your cash drops below $0.
              </p>
            ) : eligibleLenders.length === 0 ? (
              <p className="loan-empty-note">
                No Banker or other player currently has enough cash ($5+) to lend.
              </p>
            ) : (
              <form className="loan-borrow-form" onSubmit={handleBorrowSubmit}>
                <div className="loan-field">
                  <label htmlFor="loan-lender-select">Borrow from Banker or Player</label>
                  <select
                    id="loan-lender-select"
                    value={effectiveLenderId}
                    onChange={(e) => setSelectedLenderId(e.target.value)}
                    disabled={!canTransact}
                  >
                    {eligibleLenders.map((lender) => (
                      <option key={lender.id} value={lender.id}>
                        {lender.role === 'banker' ? '👑 Banker — ' : ''}
                        {lender.name} (${lender.score.toLocaleString()} available)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="loan-field">
                  <div className="loan-amount-row">
                    <label htmlFor="loan-amount-input">Amount ($5 steps)</label>
                    <span className="loan-max-hint">
                      Max: ${maxBorrowFromLender.toLocaleString()}
                    </span>
                  </div>

                  <div className="loan-stepper">
                    <button
                      type="button"
                      className="loan-step-btn"
                      onClick={() => setBorrowAmount((v) => Math.max(5, v - 25))}
                      disabled={!canTransact || clampedBorrowAmount <= 5}
                    >
                      -$25
                    </button>
                    <input
                      id="loan-amount-input"
                      type="number"
                      min={5}
                      max={maxBorrowFromLender}
                      step={5}
                      value={clampedBorrowAmount}
                      onChange={(e) => setBorrowAmount(Number(e.target.value) || 5)}
                      disabled={!canTransact}
                    />
                    <button
                      type="button"
                      className="loan-step-btn"
                      onClick={() =>
                        setBorrowAmount((v) => Math.min(maxBorrowFromLender, v + 25))
                      }
                      disabled={!canTransact || clampedBorrowAmount >= maxBorrowFromLender}
                    >
                      +$25
                    </button>
                  </div>

                  <div className="loan-quick-chips">
                    {coverNegativeAmount <= maxBorrowFromLender && (
                      <button
                        type="button"
                        className="loan-chip cover"
                        onClick={() => setBorrowAmount(coverNegativeAmount)}
                        disabled={!canTransact}
                      >
                        Cover Debt (${coverNegativeAmount})
                      </button>
                    )}
                    {quickAmounts.map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        className="loan-chip"
                        onClick={() => setBorrowAmount(Math.min(maxBorrowFromLender, amt))}
                        disabled={!canTransact || maxBorrowFromLender < 5}
                      >
                        ${Math.min(maxBorrowFromLender, amt)}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="submit"
                  className="loan-submit-btn"
                  disabled={!canTransact || clampedBorrowAmount < 5 || Boolean(pendingToSelectedLender)}
                >
                  {pendingToSelectedLender
                    ? `⏳ Waiting for ${selectedLender?.name}'s consent ($${pendingToSelectedLender.amount})…`
                    : `Request $${clampedBorrowAmount.toLocaleString()} from ${
                        selectedLender?.role === 'banker' ? 'Banker ' : ''
                      }${selectedLender?.name}`}
                </button>
              </form>
            )}

            {outgoingRequests.length > 0 && (
              <div className="loan-pending-note" data-testid="loan-pending-note">
                ⏳ Pending consent:{' '}
                {outgoingRequests
                  .map((r) => `${r.lenderName} ($${r.amount.toLocaleString()})`)
                  .join(', ')}
              </div>
            )}
          </section>

          {/* My Active Debts */}
          <section className="loan-section">
            <div className="loan-section-head">
              <h3>Your Active Debts</h3>
              <span className="loan-count">{myDebts.length}</span>
            </div>

            {myDebts.length === 0 ? (
              <p className="loan-empty-note">You have no unpaid loans. Clean slate!</p>
            ) : (
              <ul className="loan-list">
                {myDebts.map((loan) => {
                  const canFullRepay = canTransact && myScore >= loan.remaining;
                  const maxPartial = Math.min(
                    loan.remaining,
                    Math.floor(Math.max(0, myScore) / 5) * 5,
                  );
                  const canPartialRepay =
                    canTransact && myScore >= 5 && myScore < loan.remaining && maxPartial >= 5;
                  const shortfall = Math.max(0, loan.remaining - myScore);

                  return (
                    <li key={loan.id} className="loan-item debt-item">
                      <div className="loan-item-info">
                        <strong>Owe {loan.lenderName}</strong>
                        <span className="loan-item-meta">
                          Remaining: <b>${loan.remaining.toLocaleString()}</b> of $
                          {loan.amount.toLocaleString()}
                        </span>
                      </div>
                      <div className="loan-item-actions">
                        {canFullRepay ? (
                          <button
                            type="button"
                            className="loan-repay-btn"
                            onClick={() => onRepay(loan.id, loan.remaining)}
                          >
                            Pay Back (${loan.remaining.toLocaleString()})
                          </button>
                        ) : canPartialRepay ? (
                          <button
                            type="button"
                            className="loan-repay-btn partial"
                            onClick={() => onRepay(loan.id, maxPartial)}
                          >
                            Pay ${maxPartial.toLocaleString()} Now
                          </button>
                        ) : (
                          <span className="loan-shortfall">
                            {!canTransact
                              ? 'Wait for round end'
                              : `Need $${shortfall.toLocaleString()} more`}
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Owed to Me & Table Ledger */}
          {(owedToMe.length > 0 || otherLoans.length > 0) && (
            <section className="loan-section">
              <div className="loan-section-head">
                <h3>Table IOU Records</h3>
                <span className="loan-count">{owedToMe.length + otherLoans.length}</span>
              </div>
              <ul className="loan-list">
                {owedToMe.map((loan) => (
                  <li key={loan.id} className="loan-item credit-item">
                    <div className="loan-item-info">
                      <strong>{loan.borrowerName} owes you</strong>
                      <span className="loan-item-meta">
                        Remaining: <b>${loan.remaining.toLocaleString()}</b>
                      </span>
                    </div>
                    <span className="loan-status-tag credit">Lender</span>
                  </li>
                ))}
                {otherLoans.map((loan) => (
                  <li key={loan.id} className="loan-item">
                    <div className="loan-item-info">
                      <strong>
                        {loan.borrowerName} → {loan.lenderName}
                      </strong>
                      <span className="loan-item-meta">
                        Remaining: <b>${loan.remaining.toLocaleString()}</b>
                      </span>
                    </div>
                    <span className="loan-status-tag">Active IOU</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
