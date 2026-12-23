import { Injectable, Inject, Logger } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { randomUUID } from 'crypto';
import { firstValueFrom, timeout } from 'rxjs';
import { signAccessRpc } from '@work-phelo/internal-auth';
import {
  EmployeeAccessCommandPayload,
  EmployeeAccessCommandResult,
  EmployeeAccessReference,
} from '@work-phelo/types';
import {
  EventPatterns,
  WithMeta,
  InviteEmployeeEvent,
  EmployeeOffboardedEvent,
  DeactivateEmployeeAccessCommand,
  DeactivateEmployeeAccessResult,
  ResendEmployeeInviteEvent,
  ProvisionEmployeeInviteCommand,
  ProvisionEmployeeInviteResult,
  DeletePendingEmployeeInviteCommand,
  DeletePendingEmployeeInviteResult,
  ResolvePermissionRecipientsCommand,
  PermissionRecipient,
  GetUserStatusesCommand,
  UserStatusSnapshot,
  EmployeeTerminationEvent,
  ResignationSubmittedEvent,
  LeaveRequestedEvent,
  RecruitmentApplicationReceivedEvent,
  RecruitmentInterviewScheduledEvent,
  LeaveReviewedEvent,
  LeaveCancelledEvent,
  TimeCorrectionSubmittedEvent,
  AppraisalCycleStartedEvent,
  AppraisalSelfSubmittedEvent,
  AppraisalManagerReviewedEvent,
  AppraisalSelfReminderEvent,
  AppraisalManagerReminderEvent,
  SchedulePublishedEvent,
  ShiftSwapRequestedEvent,
  ShiftSwapPendingManagerEvent,
  ShiftSwapDeclinedEvent,
  ShiftSwapApprovedEvent,
  ShiftSwapRejectedEvent,
  ShiftSwapExpiredEvent,
  AnnouncementPublishedEvent,
  PayrollApprovalRequestedEvent,
  PayrollDecisionEvent,
  PayslipShareEvent,
  InAppNotificationCreateEvent,
} from '@work-phelo/types';

@Injectable()
export class RabbitMQPublisher {
  employeeAccessCommand(
    pattern: string,
    payload: EmployeeAccessCommandPayload | EmployeeAccessReference,
  ) {
    return firstValueFrom(
      this.authClient
        .send<EmployeeAccessCommandResult>(
          pattern,
          signAccessRpc('hr-service', pattern, payload),
        )
        .pipe(timeout(this.rmqTimeoutMs)),
    );
  }
  employeeAccessLifecycle(
    payload: import('@work-phelo/types').EmployeeAccessLifecycle,
  ) {
    return firstValueFrom(
      this.authClient
        .send<
          import('@work-phelo/types').EmployeeAccessLifecycleResult
        >('auth.employee_access.lifecycle.v1', signAccessRpc('hr-service', 'auth.employee_access.lifecycle.v1', payload))
        .pipe(timeout(this.rmqTimeoutMs)),
    );
  }
  employeeAccessAccount(
    payload: import('@work-phelo/types').EmployeeAccessAccountRequest,
  ) {
    return firstValueFrom(
      this.authClient
        .send<
          import('@work-phelo/types').EmployeeAccessAccount
        >('auth.employee_access.account.v1', signAccessRpc('hr-service', 'auth.employee_access.account.v1', payload))
        .pipe(timeout(this.rmqTimeoutMs)),
    );
  }
  employeeAccessSnapshot(
    payload: import('@work-phelo/types').EmployeeAccessSnapshotRequest,
  ) {
    return firstValueFrom(
      this.authClient
        .send<
          import('@work-phelo/types').EmployeeAccessSnapshot
        >('auth.employee_access.snapshot.v1', signAccessRpc('hr-service', 'auth.employee_access.snapshot.v1', payload))
        .pipe(timeout(this.rmqTimeoutMs)),
    );
  }
  recoverEmployeeAccess(
    payload: import('@work-phelo/types').EmployeeAccessRecovery,
  ) {
    return firstValueFrom(
      this.authClient
        .send<
          import('@work-phelo/types').EmployeeAccessRecoveryResult
        >('auth.employee_access.recover.v1', signAccessRpc('hr-service', 'auth.employee_access.recover.v1', payload))
        .pipe(timeout(this.rmqTimeoutMs)),
    );
  }
  private readonly logger = new Logger(RabbitMQPublisher.name);
  private readonly rmqTimeoutMs = Number(
    process.env.RABBITMQ_RPC_TIMEOUT_MS ?? 10000,
  );
  readonly bulkRmqTimeoutMs = Number(
    process.env.RABBITMQ_BULK_RPC_TIMEOUT_MS ?? 30000,
  );

  constructor(
    @Inject('NOTIFICATION_SERVICE')
    private readonly notificationClient: ClientProxy,
    @Inject('AUTH_SERVICE') private readonly authClient: ClientProxy,
  ) {}

  private normalizeRpcError(err: unknown): Error & {
    statusCode?: number;
    error?: string;
  } {
    if (err instanceof Error) {
      return err;
    }

    const remote =
      err && typeof err === 'object' && 'message' in err
        ? (err as {
            message?: unknown;
            statusCode?: unknown;
            error?: unknown;
          })
        : undefined;

    const payload =
      remote?.message &&
      typeof remote.message === 'object' &&
      !Array.isArray(remote.message)
        ? (remote.message as {
            message?: unknown;
            statusCode?: unknown;
            error?: unknown;
          })
        : remote;

    const message =
      typeof payload?.message === 'string'
        ? payload.message
        : typeof remote?.message === 'string'
          ? remote.message
          : String(err);
    const wrapped = new Error(message) as Error & {
      statusCode?: number;
      error?: string;
    };

    if (typeof payload?.statusCode === 'number') {
      wrapped.statusCode = payload.statusCode;
    } else if (typeof remote?.statusCode === 'number') {
      wrapped.statusCode = remote.statusCode;
    }

    if (typeof payload?.error === 'string') {
      wrapped.error = payload.error;
    } else if (typeof remote?.error === 'string') {
      wrapped.error = remote.error;
    }

    return wrapped;
  }

  // ── Internal publish ───────────────────────────────────────────────────────

  private publish<T extends object>(
    client: ClientProxy,
    pattern: string,
    data: T,
    correlationId?: string,
  ): Promise<void> {
    const envelope: WithMeta<T> = {
      ...data,
      _meta: {
        messageId: randomUUID(),
        correlationId: correlationId ?? randomUUID(),
        timestamp: new Date().toISOString(),
      },
    };

    this.logger.log(
      `Publishing ${pattern} | msgId=${envelope._meta.messageId} | corrId=${envelope._meta.correlationId}`,
    );

    return new Promise((resolve, reject) => {
      let settled = false;
      const subscription = client.emit(pattern, envelope).subscribe({
        complete: () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve();
        },
        error: (err) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          this.logger.error(
            `Failed to publish ${pattern} | corrId=${envelope._meta.correlationId}`,
            err,
          );
          reject(err instanceof Error ? err : new Error(String(err)));
        },
      });
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        subscription.unsubscribe();
        const error = new Error(
          `Timed out publishing ${pattern} after ${this.rmqTimeoutMs}ms`,
        );
        this.logger.error(
          `${error.message} | corrId=${envelope._meta.correlationId}`,
        );
        reject(error);
      }, this.rmqTimeoutMs);
    });
  }

  private request<T extends object, TResult>(
    client: ClientProxy,
    pattern: string,
    data: T,
    correlationId?: string,
    timeoutMs: number = this.rmqTimeoutMs,
  ): Promise<TResult> {
    const envelope: WithMeta<T> = {
      ...data,
      _meta: {
        messageId: randomUUID(),
        correlationId: correlationId ?? randomUUID(),
        timestamp: new Date().toISOString(),
      },
    };

    this.logger.log(
      `Requesting ${pattern} | msgId=${envelope._meta.messageId} | corrId=${envelope._meta.correlationId}`,
    );

    return new Promise<TResult>((resolve, reject) => {
      let settled = false;
      const subscription = client
        .send<TResult, WithMeta<T>>(pattern, envelope)
        .subscribe({
          next: (result) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(result);
            subscription.unsubscribe();
          },
          error: (err) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            this.logger.error(
              `Failed to request ${pattern} | corrId=${envelope._meta.correlationId}`,
              err,
            );
            reject(this.normalizeRpcError(err));
          },
          complete: () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            reject(
              new Error(
                `Request ${pattern} completed without a response payload`,
              ),
            );
          },
        });
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        subscription.unsubscribe();
        const error = new Error(
          `Timed out requesting ${pattern} after ${timeoutMs}ms`,
        );
        this.logger.error(
          `${error.message} | corrId=${envelope._meta.correlationId}`,
        );
        reject(error);
      }, timeoutMs);
    });
  }

  // ── HR → Auth ──────────────────────────────────────────────────────────────

  authInviteEmployee(
    data: InviteEmployeeEvent,
    correlationId?: string,
  ): Promise<void> {
    return this.publish(
      this.authClient,
      EventPatterns.AUTH_INVITE_EMPLOYEE,
      data,
      correlationId,
    );
  }

  authEmployeeOffboarded(
    data: EmployeeOffboardedEvent,
    correlationId?: string,
  ): Promise<void> {
    return this.authDeactivateEmployeeAccess(data, correlationId).then(
      () => undefined,
    );
  }

  authResendEmployeeInvite(
    data: ResendEmployeeInviteEvent,
    correlationId?: string,
  ): Promise<void> {
    return this.publish(
      this.authClient,
      EventPatterns.AUTH_RESEND_EMPLOYEE_INVITE,
      data,
      correlationId,
    );
  }

  authProvisionEmployeeInvite(
    data: ProvisionEmployeeInviteCommand,
    correlationId?: string,
    timeoutMs?: number,
  ): Promise<ProvisionEmployeeInviteResult> {
    return this.request(
      this.authClient,
      EventPatterns.AUTH_PROVISION_EMPLOYEE_INVITE,
      data,
      correlationId,
      timeoutMs,
    );
  }

  authDeletePendingEmployeeInvite(
    data: DeletePendingEmployeeInviteCommand,
    correlationId?: string,
  ): Promise<DeletePendingEmployeeInviteResult> {
    return firstValueFrom(
      this.authClient
        .send<DeletePendingEmployeeInviteResult>(
          EventPatterns.AUTH_DELETE_PENDING_EMPLOYEE_INVITE,
          signAccessRpc(
            'hr-service',
            EventPatterns.AUTH_DELETE_PENDING_EMPLOYEE_INVITE,
            data,
          ),
        )
        .pipe(timeout(this.rmqTimeoutMs)),
    );
  }

  authDeactivateEmployeeAccess(
    data: DeactivateEmployeeAccessCommand,
    correlationId?: string,
  ): Promise<DeactivateEmployeeAccessResult> {
    return firstValueFrom(
      this.authClient
        .send<DeactivateEmployeeAccessResult>(
          EventPatterns.AUTH_DEACTIVATE_EMPLOYEE_ACCESS,
          signAccessRpc(
            'hr-service',
            EventPatterns.AUTH_DEACTIVATE_EMPLOYEE_ACCESS,
            data,
          ),
        )
        .pipe(timeout(this.rmqTimeoutMs)),
    );
  }

  authResolvePermissionRecipients(
    data: ResolvePermissionRecipientsCommand,
    correlationId?: string,
  ): Promise<PermissionRecipient[]> {
    return this.request(
      this.authClient,
      EventPatterns.AUTH_RESOLVE_PERMISSION_RECIPIENTS,
      data,
      correlationId,
    );
  }

  async authGetUserStatuses(
    data: GetUserStatusesCommand,
    correlationId?: string,
  ): Promise<UserStatusSnapshot[]> {
    const ids = [...new Set(data.userIds)];
    const results: UserStatusSnapshot[] = [];
    for (let offset = 0; offset < ids.length; offset += 100) {
      const batch = { ...data, userIds: ids.slice(offset, offset + 100) };
      results.push(
        ...(await firstValueFrom(
          this.authClient
            .send<
              UserStatusSnapshot[]
            >(EventPatterns.AUTH_GET_USER_STATUSES, signAccessRpc('hr-service', EventPatterns.AUTH_GET_USER_STATUSES, batch))
            .pipe(timeout(this.rmqTimeoutMs)),
        )),
      );
    }
    return results;
  }

  // ── HR → Notification ──────────────────────────────────────────────────────

  notificationInAppCreate(
    data: InAppNotificationCreateEvent,
    correlationId?: string,
  ): Promise<void> {
    return this.publish(
      this.notificationClient,
      EventPatterns.NOTIFICATION_IN_APP_CREATE,
      data,
      correlationId,
    );
  }

  async notificationInAppCreateMany(
    notifications: InAppNotificationCreateEvent[],
    correlationId?: string,
  ): Promise<void> {
    await Promise.all(
      notifications.map((notification) =>
        this.notificationInAppCreate(notification, correlationId),
      ),
    );
  }

  notificationEmployeeTermination(
    data: EmployeeTerminationEvent,
    correlationId?: string,
  ): Promise<void> {
    return this.publish(
      this.notificationClient,
      EventPatterns.NOTIFY_EMPLOYEE_TERMINATION,
      data,
      correlationId,
    );
  }

  notificationAnnouncementPublished(
    data: AnnouncementPublishedEvent,
    correlationId?: string,
  ): Promise<void> {
    return this.publish(
      this.notificationClient,
      EventPatterns.NOTIFY_ANNOUNCEMENT_PUBLISHED,
      data,
      correlationId,
    );
  }

  notificationResignationSubmitted(
    data: ResignationSubmittedEvent,
    correlationId?: string,
  ): Promise<void> {
    return this.publish(
      this.notificationClient,
      EventPatterns.NOTIFY_RESIGNATION_SUBMITTED,
      data,
      correlationId,
    );
  }

  notificationRecruitmentApplicationReceived(
    data: RecruitmentApplicationReceivedEvent,
    correlationId?: string,
  ): Promise<void> {
    return this.publish(
      this.notificationClient,
      EventPatterns.NOTIFY_RECRUITMENT_APPLICATION_RECEIVED,
      data,
      correlationId,
    );
  }

  notificationRecruitmentInterviewScheduled(
    data: RecruitmentInterviewScheduledEvent,
    correlationId?: string,
  ): Promise<void> {
    return this.publish(
      this.notificationClient,
      EventPatterns.NOTIFY_RECRUITMENT_INTERVIEW_SCHEDULED,
      data,
      correlationId,
    );
  }

  notificationLeaveRequested(
    data: LeaveRequestedEvent,
    correlationId?: string,
  ): Promise<void> {
    return this.publish(
      this.notificationClient,
      EventPatterns.NOTIFY_LEAVE_REQUESTED,
      data,
      correlationId,
    );
  }

  notificationLeaveReviewed(
    data: LeaveReviewedEvent,
    correlationId?: string,
  ): Promise<void> {
    return this.publish(
      this.notificationClient,
      EventPatterns.NOTIFY_LEAVE_REVIEWED,
      data,
      correlationId,
    );
  }

  notificationLeaveCancelled(
    data: LeaveCancelledEvent,
    correlationId?: string,
  ): Promise<void> {
    return this.publish(
      this.notificationClient,
      EventPatterns.NOTIFY_LEAVE_CANCELLED,
      data,
      correlationId,
    );
  }

  notificationTimeCorrectionSubmitted(
    data: TimeCorrectionSubmittedEvent,
    correlationId?: string,
  ): Promise<void> {
    return this.publish(
      this.notificationClient,
      EventPatterns.NOTIFY_TIME_CORRECTION_SUBMITTED,
      data,
      correlationId,
    );
  }

  notificationAppraisalCycleStarted(
    data: AppraisalCycleStartedEvent,
    correlationId?: string,
  ): Promise<void> {
    return this.publish(
      this.notificationClient,
      EventPatterns.NOTIFY_APPRAISAL_CYCLE_STARTED,
      data,
      correlationId,
    );
  }

  notificationAppraisalSelfSubmitted(
    data: AppraisalSelfSubmittedEvent,
    correlationId?: string,
  ): Promise<void> {
    return this.publish(
      this.notificationClient,
      EventPatterns.NOTIFY_APPRAISAL_SELF_SUBMITTED,
      data,
      correlationId,
    );
  }

  notificationAppraisalManagerReviewed(
    data: AppraisalManagerReviewedEvent,
    correlationId?: string,
  ): Promise<void> {
    return this.publish(
      this.notificationClient,
      EventPatterns.NOTIFY_APPRAISAL_MANAGER_REVIEWED,
      data,
      correlationId,
    );
  }

  notificationAppraisalSelfReminder(
    data: AppraisalSelfReminderEvent,
    correlationId?: string,
  ): Promise<void> {
    return this.publish(
      this.notificationClient,
      EventPatterns.NOTIFY_APPRAISAL_SELF_REMINDER,
      data,
      correlationId,
    );
  }

  notificationAppraisalManagerReminder(
    data: AppraisalManagerReminderEvent,
    correlationId?: string,
  ): Promise<void> {
    return this.publish(
      this.notificationClient,
      EventPatterns.NOTIFY_APPRAISAL_MANAGER_REMINDER,
      data,
      correlationId,
    );
  }

  notificationSchedulePublished(
    data: SchedulePublishedEvent,
    correlationId?: string,
  ): Promise<void> {
    return this.publish(
      this.notificationClient,
      EventPatterns.NOTIFY_SCHEDULE_PUBLISHED,
      data,
      correlationId,
    );
  }

  notificationShiftSwapRequested(
    data: ShiftSwapRequestedEvent,
    correlationId?: string,
  ): Promise<void> {
    return this.publish(
      this.notificationClient,
      EventPatterns.NOTIFY_SHIFT_SWAP_REQUESTED,
      data,
      correlationId,
    );
  }

  notificationShiftSwapPendingManager(
    data: ShiftSwapPendingManagerEvent,
    correlationId?: string,
  ): Promise<void> {
    return this.publish(
      this.notificationClient,
      EventPatterns.NOTIFY_SHIFT_SWAP_PENDING_MANAGER,
      data,
      correlationId,
    );
  }

  notificationShiftSwapDeclined(
    data: ShiftSwapDeclinedEvent,
    correlationId?: string,
  ): Promise<void> {
    return this.publish(
      this.notificationClient,
      EventPatterns.NOTIFY_SHIFT_SWAP_DECLINED,
      data,
      correlationId,
    );
  }

  notificationShiftSwapApproved(
    data: ShiftSwapApprovedEvent,
    correlationId?: string,
  ): Promise<void> {
    return this.publish(
      this.notificationClient,
      EventPatterns.NOTIFY_SHIFT_SWAP_APPROVED,
      data,
      correlationId,
    );
  }

  notificationShiftSwapRejected(
    data: ShiftSwapRejectedEvent,
    correlationId?: string,
  ): Promise<void> {
    return this.publish(
      this.notificationClient,
      EventPatterns.NOTIFY_SHIFT_SWAP_REJECTED,
      data,
      correlationId,
    );
  }

  notificationShiftSwapExpired(
    data: ShiftSwapExpiredEvent,
    correlationId?: string,
  ): Promise<void> {
    return this.publish(
      this.notificationClient,
      EventPatterns.NOTIFY_SHIFT_SWAP_EXPIRED,
      data,
      correlationId,
    );
  }

  notificationPayrollApprovalRequested(
    data: PayrollApprovalRequestedEvent,
    correlationId?: string,
  ): Promise<void> {
    return this.publish(
      this.notificationClient,
      EventPatterns.NOTIFY_PAYROLL_APPROVAL_REQUESTED,
      data,
      correlationId,
    );
  }

  notificationPayslipShare(
    data: PayslipShareEvent,
    correlationId?: string,
  ): Promise<void> {
    return this.publish(
      this.notificationClient,
      EventPatterns.NOTIFY_PAYSLIP_SHARE,
      data,
      correlationId,
    );
  }

  notificationPayrollDecision(
    data: PayrollDecisionEvent,
    correlationId?: string,
  ): Promise<void> {
    return this.publish(
      this.notificationClient,
      EventPatterns.NOTIFY_PAYROLL_DECISION,
      data,
      correlationId,
    );
  }
}
