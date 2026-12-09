'use client';

import { useState } from 'react';
import { extractError } from '@/lib/extractError';
import { Modal } from '@/components/organisms/shared/Modal';
import { Button } from '@/components/atoms/Button';
import { Badge } from '@/components/atoms/Badge';
import { useToast } from '@/hooks/useToast';
import { inputClass } from '@/lib/utils';
import {
  useLeaveBalances,
  useReviewLeaveRequest,
  useRevokeLeaveRequest,
} from '@/hooks/hr/useLeave';
import { LeaveRequest, LeaveRequestStatus } from '@/types/hr';
import { isExceedsAccrued } from '@/components/organisms/hr/leave/ApplyLeavePanel';
import { ConfirmModal } from '@/components/organisms/hr/payroll/pay-components/ConfirmModal';

interface LeaveRequestDetailPanelProps {
  isOpen: boolean;
  onClose: () => void;
  tenantSlug: string;
  request: LeaveRequest | null;
  canReview: boolean;
}

const STATUS_VARIANT: Record<LeaveRequestStatus, 'success' | 'warning' | 'danger' | 'neutral'> = {
  APPROVED: 'success',
  PENDING: 'warning',
  REJECTED: 'danger',
  CANCELLED: 'neutral',
};

function formatDate(d: string) {
  return new Date(d).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <p className="text-xs font-medium text-gray-400 uppercase tracking-wide">{label}</p>
      <div className="text-sm text-gray-900">{children}</div>
    </div>
  );
}

export function LeaveRequestDetailPanel({
  isOpen,
  onClose,
  request,
  canReview,
}: LeaveRequestDetailPanelProps) {
  const toast = useToast();
  const [reviewNote, setReviewNote] = useState('');
  const [confirmAction, setConfirmAction] = useState<'approve' | 'reject' | 'revoke' | null>(null);

  /* ── Employee balance for this leave type ── */
  const { data: employeeBalances = [] } = useLeaveBalances(request?.employeeId, {
    enabled: isOpen && !!request?.employeeId,
  });

  const typeBalance = employeeBalances.find((b) => b.leaveTypeId === request?.leaveTypeId);

  // This request's days are already pending, so it exceeds the accrual when used + pending is past it.
  const exceedsAccrued =
    !!typeBalance?.isAccrued &&
    typeBalance.accrued !== undefined &&
    typeBalance.used + typeBalance.pending > typeBalance.accrued;

  const { mutate: reviewRequest, isPending: isReviewing } = useReviewLeaveRequest();
  const { mutate: revokeRequest, isPending: isRevoking } = useRevokeLeaveRequest();
  const isPending = isReviewing || isRevoking;

  const handleClose = () => {
    setConfirmAction(null);
    setReviewNote('');
    onClose();
  };

  const handleBack = () => {
    setConfirmAction(null);
    setReviewNote('');
  };

  // An approval past the accrued days waits here until the approver confirms.
  const [awaitingAccrualConfirm, setAwaitingAccrualConfirm] = useState<string | null>(null);

  const approve = (confirmExceedsAccrued?: boolean) => {
    if (!request) return;
    reviewRequest(
      {
        id: request.id,
        action: 'APPROVED',
        note: reviewNote || undefined,
        confirmExceedsAccrued,
      },
      {
        onSuccess: () => {
          setAwaitingAccrualConfirm(null);
          toast.success('Leave request approved');
          handleClose();
        },
        onError: (err) => {
          if (isExceedsAccrued(err)) {
            setAwaitingAccrualConfirm(
              (err as { response?: { data?: { message?: string } } }).response?.data?.message ??
                'This leave exceeds the accrued amount.',
            );
            return;
          }
          setAwaitingAccrualConfirm(null);
          toast.error(extractError(err, 'Something went wrong'));
          setConfirmAction(null);
        },
      },
    );
  };

  const handleConfirm = () => {
    if (!confirmAction || !request) return;
    if (confirmAction === 'approve') {
      approve();
      return;
    }
    if (confirmAction === 'revoke') {
      revokeRequest(
        { id: request.id, note: reviewNote.trim() },
        {
          onSuccess: ({ daysUsed, daysRefunded }) => {
            toast.success(
              `Leave ended. ${daysUsed} day${daysUsed !== 1 ? 's' : ''} counted as used, ${daysRefunded} returned to the balance.`,
            );
            handleClose();
          },
          onError: (err) => {
            toast.error(extractError(err, 'Something went wrong'));
            setConfirmAction(null);
          },
        },
      );
      return;
    }
    reviewRequest(
      {
        id: request.id,
        action: 'REJECTED',
        note: reviewNote || undefined,
      },
      {
        onSuccess: () => {
          toast.success('Leave request rejected');
          handleClose();
        },
        onError: (err) => {
          toast.error(extractError(err, 'Something went wrong'));
          setConfirmAction(null);
        },
      },
    );
  };

  if (!request) return null;

  const isPending_ = request.status === 'PENDING';
  // The leave can only be ended while it is still running or yet to start (server re-checks, in UTC).
  const canRevoke =
    canReview &&
    request.status === 'APPROVED' &&
    request.endDate.slice(0, 10) >= new Date().toISOString().slice(0, 10);
  const revokeNeedsNote = confirmAction === 'revoke' && reviewNote.trim().length === 0;

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={handleClose}
        title="Leave Request"
        width="max-w-lg"
        height="max-h-[90vh]"
        description={`Submitted by ${request.employeeName}`}
        footer={
          confirmAction ? (
            <div className="flex w-full items-center gap-3">
              <Button variant="secondary" onClick={handleBack} disabled={isPending}>
                Back
              </Button>
              <div className="flex-1" />
              <Button
                variant={confirmAction === 'approve' ? 'primary' : 'danger'}
                isLoading={isPending}
                disabled={revokeNeedsNote}
                loadingText={
                  confirmAction === 'approve'
                    ? 'Approving...'
                    : confirmAction === 'revoke'
                      ? 'Ending leave...'
                      : 'Rejecting...'
                }
                onClick={handleConfirm}
              >
                {confirmAction === 'approve'
                  ? 'Confirm Approval'
                  : confirmAction === 'revoke'
                    ? 'End Leave'
                    : 'Confirm Rejection'}
              </Button>
            </div>
          ) : isPending_ && canReview ? (
            <div className="flex w-full items-center gap-3">
              <Button variant="danger" onClick={() => setConfirmAction('reject')}>
                Reject
              </Button>
              <div className="flex-1" />
              <Button onClick={() => setConfirmAction('approve')}>Approve</Button>
            </div>
          ) : canRevoke ? (
            <div className="flex w-full items-center gap-3">
              <Button variant="danger" onClick={() => setConfirmAction('revoke')}>
                End leave early
              </Button>
              <div className="flex-1" />
              <Button variant="secondary" onClick={handleClose}>
                Close
              </Button>
            </div>
          ) : (
            <div className="flex justify-end">
              <Button variant="secondary" onClick={handleClose}>
                Close
              </Button>
            </div>
          )
        }
      >
        <div className="flex flex-col gap-5 px-0.5 py-4">
          {confirmAction ? (
            <>
              {/* Condensed summary */}
              <div className="grid grid-cols-2 gap-x-6 gap-y-4 p-4 rounded-2xl bg-gray-50 border border-gray-100">
                <DetailRow label="Employee">{request.employeeName}</DetailRow>
                <DetailRow label="Leave Type">{request.leaveTypeName}</DetailRow>
                <DetailRow label="Start Date">{formatDate(request.startDate)}</DetailRow>
                <DetailRow label="End Date">{formatDate(request.endDate)}</DetailRow>
                <DetailRow label="Working Days">
                  <span className="font-semibold text-brand">
                    {request.totalDays} day{request.totalDays !== 1 ? 's' : ''}
                  </span>
                </DetailRow>
              </div>

              {confirmAction === 'revoke' && (
                <p className="text-sm text-gray-600 bg-orange-50 border border-orange-100 rounded-xl p-3">
                  Working days before today stay counted as used. Today and the remaining working
                  days are returned to the employee&apos;s balance.
                </p>
              )}

              {/* Reviewer note */}
              <div className="flex flex-col gap-(--field-label-gap,0.125rem)">
                <label className="text-xs font-semibold text-gray-400 uppercase tracking-wide">
                  {confirmAction === 'revoke' ? 'Reason' : 'Note for Employee'}{' '}
                  <span className="normal-case font-normal text-gray-400">
                    {confirmAction === 'revoke' ? '(required)' : '(optional)'}
                  </span>
                </label>
                <textarea
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                  placeholder="Add a note visible to the employee..."
                  rows={3}
                  className={inputClass(undefined, 'resize-none')}
                  autoFocus
                />
              </div>
            </>
          ) : (
            <>
              {/* Status */}
              <div className="flex items-center gap-2">
                <Badge variant={STATUS_VARIANT[request.status]} label={request.status} />
                {(request.reviewedByName || request.reviewedAt) && (
                  <span className="text-xs text-gray-400">
                    {request.reviewedByName ? `by ${request.reviewedByName}` : ''}
                    {request.reviewedByName && request.reviewedAt ? ' · ' : ''}
                    {request.reviewedAt ? formatDate(request.reviewedAt) : ''}
                  </span>
                )}
              </div>

              {request.revokedAt && request.originalTotalDays !== undefined && (
                <p className="text-sm text-gray-600 bg-gray-50 border border-gray-100 rounded-xl p-3">
                  Ended early on {formatDate(request.revokedAt)}
                  {request.revokedByName ? ` by ${request.revokedByName}` : ''}. Originally{' '}
                  {request.originalTotalDays} day{request.originalTotalDays !== 1 ? 's' : ''}
                  {request.originalEndDate ? ` to ${formatDate(request.originalEndDate)}` : ''}, now{' '}
                  {request.totalDays}.
                  {request.revocationNote ? ` Reason: ${request.revocationNote}` : ''}
                </p>
              )}

              {/* Request details */}
              <div className="grid grid-cols-2 gap-x-6 gap-y-4 p-4 rounded-2xl bg-gray-50 border border-gray-100">
                <DetailRow label="Employee">{request.employeeName}</DetailRow>
                <DetailRow label="Leave Type">{request.leaveTypeName}</DetailRow>
                <DetailRow label="Start Date">{formatDate(request.startDate)}</DetailRow>
                <DetailRow label="End Date">{formatDate(request.endDate)}</DetailRow>
                <DetailRow label="Working Days">
                  <span className="font-semibold text-brand">
                    {request.totalDays} day{request.totalDays !== 1 ? 's' : ''}
                  </span>
                </DetailRow>
                <DetailRow label="Date Submitted">{formatDate(request.createdAt)}</DetailRow>
              </div>

              {/* Employee balance for this leave type — only relevant while still pending */}
              {isPending_ && typeBalance && (
                <div className="flex flex-col gap-2 p-4 rounded-2xl border border-gray-200">
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">
                    {request.employeeName}&apos;s {typeBalance.leaveTypeName} Balance
                  </p>
                  <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-brand rounded-full"
                      style={{
                        width: `${typeBalance.entitled > 0 ? Math.min(100, (typeBalance.used / typeBalance.entitled) * 100) : 0}%`,
                      }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs text-gray-500">
                    <span>
                      <span className="font-semibold text-gray-900">{typeBalance.remaining}</span>{' '}
                      {typeBalance.isAccrued ? 'available' : 'remaining'} of {typeBalance.entitled}
                    </span>
                    <span>{typeBalance.used} used</span>
                  </div>
                  {typeBalance.pending > 0 && (
                    <p className="text-xs text-orange-500">
                      {typeBalance.pending} day{typeBalance.pending !== 1 ? 's' : ''} in pending
                      requests
                    </p>
                  )}
                  {exceedsAccrued && (
                    <p className="text-xs text-orange-600 font-medium">
                      ⚠ Exceeds the accrued amount ({typeBalance.accrued} earned so far)
                    </p>
                  )}
                  {!typeBalance.isAccrued && request.totalDays > typeBalance.remaining && (
                    <p className="text-xs text-orange-600 font-medium">
                      ⚠ Request exceeds available balance by{' '}
                      {request.totalDays - typeBalance.remaining} day
                      {request.totalDays - typeBalance.remaining !== 1 ? 's' : ''}
                    </p>
                  )}
                </div>
              )}

              {/* Employee notes */}
              {request.reason && (
                <div className="flex flex-col gap-1.5">
                  <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">
                    Employee Notes
                  </p>
                  <p className="text-sm text-gray-700 bg-gray-50 rounded-xl p-3 border border-gray-100">
                    {request.reason}
                  </p>
                </div>
              )}

              {/* Documentation */}
              {request.documentationUrl && (
                <div className="flex flex-col gap-1.5">
                  <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">
                    Documentation
                  </p>
                  <a
                    href={request.documentationUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sm text-brand underline underline-offset-2 hover:opacity-70 transition-opacity break-all"
                  >
                    {request.documentationUrl}
                  </a>
                </div>
              )}

              {/* Reviewer note — read-only once already reviewed */}
              {!isPending_ && request.reviewNote && (
                <div className="flex flex-col gap-1.5">
                  <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">
                    Reviewer Note
                  </p>
                  <p className="text-sm text-gray-700 bg-gray-50 rounded-xl p-3 border border-gray-100">
                    {request.reviewNote}
                  </p>
                </div>
              )}
            </>
          )}
        </div>
      </Modal>
      <ConfirmModal
        isOpen={awaitingAccrualConfirm !== null}
        title="Exceeds the accrued amount"
        description={`${awaitingAccrualConfirm ?? ''} Do you want to proceed?`}
        confirmLabel="Proceed"
        isLoading={isReviewing}
        onConfirm={() => approve(true)}
        onCancel={() => setAwaitingAccrualConfirm(null)}
      />
    </>
  );
}
