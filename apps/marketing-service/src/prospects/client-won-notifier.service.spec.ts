/* eslint-disable @typescript-eslint/no-unsafe-member-access */
import { InAppNotificationCreateEvent } from '@work-phelo/types';
import { AuthDirectoryClient } from '../appointments/auth-directory.client';
import { AssigneesService } from '../assignees/assignees.service';
import { MarketingRabbitPublisher } from '../messaging/rabbitmq.publisher';
import { PrismaService } from '../prisma/prisma.service';
import {
  ClientWonNotifier,
  ProspectStageChange,
} from './client-won-notifier.service';

describe('ClientWonNotifier', () => {
  const stages = [
    { id: 'open', name: 'Proposal', probability: 60 },
    { id: 'won', name: 'Deal Sealed', probability: 100 },
    { id: 'paid', name: 'Paid', probability: 100 },
  ];
  const change: ProspectStageChange = {
    tenantId: 'tenant-1',
    prospectId: 'prospect-1',
    companyName: 'Acme',
    stageId: 'won',
    previousStageId: 'open',
    assignedUserId: 'owner',
    actorUserId: 'actor',
  };

  const findMany = jest.fn();
  const nameFor = jest.fn();
  const moduleUsers = jest.fn();
  const resolvePermissionRecipients = jest.fn();
  const inAppCreateMany = jest.fn();
  const notifier = new ClientWonNotifier(
    { marketingPipelineStage: { findMany } } as unknown as PrismaService,
    { nameFor } as unknown as AssigneesService,
    { moduleUsers } as unknown as AuthDirectoryClient,
    {
      resolvePermissionRecipients,
      inAppCreateMany,
    } as unknown as MarketingRabbitPublisher,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    findMany.mockResolvedValue(stages);
    nameFor.mockResolvedValue('Ama Mensah');
    moduleUsers.mockResolvedValue([
      { id: 'owner', status: 'ACTIVE' },
      { id: 'gone', status: 'SUSPENDED' },
      { id: 'admin', status: 'ACTIVE' },
    ]);
    resolvePermissionRecipients.mockResolvedValue([
      { userId: 'admin', role: 'TENANT_ADMIN' },
      { userId: 'second-admin', role: 'TENANT_ADMIN' },
    ]);
  });

  it('tells each active marketing user and tenant admin once, with the stage and owner', async () => {
    await notifier.stageChanged(change);

    expect(findMany.mock.calls[0][0].where.tenantId).toBe('tenant-1');
    expect(moduleUsers).toHaveBeenCalledWith('tenant-1');
    expect(nameFor).toHaveBeenCalledWith('tenant-1', 'owner');
    const [[events]] = inAppCreateMany.mock.calls as [
      [InAppNotificationCreateEvent[]],
    ];
    expect(events.map((e) => e.recipientUserId)).toEqual([
      'owner',
      'admin',
      'second-admin',
    ]);
    expect(events[0]).toMatchObject({
      eventId: 'client-won:prospect-1:owner',
      tenantId: 'tenant-1',
      type: 'MARKETING_CLIENT_WON',
      message: 'Acme: Deal Sealed, by Ama Mensah',
      metadata: {
        companyName: 'Acme',
        stageName: 'Deal Sealed',
        wonByName: 'Ama Mensah',
      },
    });
  });

  it('names whoever moved the stage when nobody is assigned', async () => {
    await notifier.stageChanged({ ...change, assignedUserId: null });
    expect(nameFor).toHaveBeenCalledWith('tenant-1', 'actor');
  });

  it.each([
    ['the stage is unchanged', { previousStageId: 'won' }],
    ['the new stage is below 100%', { stageId: 'open', previousStageId: null }],
    ['it was already at 100%', { stageId: 'paid', previousStageId: 'won' }],
  ])('stays quiet when %s', async (_case, patch) => {
    await notifier.stageChanged({ ...change, ...patch });
    expect(inAppCreateMany).not.toHaveBeenCalled();
  });

  it('never fails the caller when a lookup fails', async () => {
    moduleUsers.mockRejectedValue(new Error('auth is down'));
    await expect(notifier.stageChanged(change)).resolves.toBeUndefined();
    expect(inAppCreateMany).not.toHaveBeenCalled();
  });
});
