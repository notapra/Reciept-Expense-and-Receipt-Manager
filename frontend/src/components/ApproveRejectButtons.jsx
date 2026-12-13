/**
 * Approve and Reject are ALWAYS rendered.
 * Disabled (with tooltip) when role is not owner/admin, or expense not pending.
 * Server still enforces the rule.
 */
import { useState } from 'react';

export default function ApproveRejectButtons({
  isAdmin,
  status,
  onApprove,
  onReject,
  busy = false,
}) {
  const [showReject, setShowReject] = useState(false);
  const [note, setNote] = useState('');

  const canAct = isAdmin && status === 'pending';
  const adminTooltip = 'Only admins can approve expenses';
  const pendingTooltip = status !== 'pending' ? 'Only pending expenses can be approved' : adminTooltip;

  const handleReject = () => {
    if (!note.trim()) return;
    onReject(note.trim());
    setShowReject(false);
    setNote('');
  };

  return (
    <div className="approve-reject">
      <button
        type="button"
        className="btn btn-success"
        disabled={!canAct || busy}
        title={!isAdmin ? adminTooltip : status !== 'pending' ? pendingTooltip : 'Approve expense'}
        onClick={onApprove}
      >
        Approve
      </button>
      <button
        type="button"
        className="btn btn-danger"
        disabled={!canAct || busy}
        title={!isAdmin ? adminTooltip : status !== 'pending' ? 'Only pending expenses can be rejected' : 'Reject expense'}
        onClick={() => setShowReject(true)}
      >
        Reject
      </button>

      {showReject && (
        <div className="modal-backdrop" onClick={() => setShowReject(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Reject expense</h3>
            <p>A rejection note is required.</p>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              placeholder="Reason for rejection…"
            />
            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setShowReject(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={!note.trim() || busy}
                onClick={handleReject}
              >
                Confirm Reject
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
