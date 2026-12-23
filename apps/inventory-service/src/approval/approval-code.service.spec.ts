import { ApprovalCodeClient } from './approval-code.client';
import { PrismaService } from '../prisma/prisma.service';
import { ApprovalCodeService } from './approval-code.service';

const user = { tenantId: 'tenant-a', id: 'user-a' };
const record = {
  action: 'TRANSFER' as const,
  id: 'tr-1',
  version: new Date('2026-12-22T10:00:00Z'),
};
const proof = { challengeToken: 'a'.repeat(64), code: '123456' };

describe('ApprovalCodeService', () => {
  const client = { start: jest.fn(), verify: jest.fn() };
  const inventorySettings = { findUnique: jest.fn(), upsert: jest.fn() };
  const service = new ApprovalCodeService(
    client as unknown as ApprovalCodeClient,
    { inventorySettings } as unknown as PrismaService,
  );
  const off = { requireApprovalCode: false, updatedBy: 'user-a', updatedAt: new Date(0) };

  beforeEach(() => jest.resetAllMocks());

  it('binds the code to the approver, the record and its last change', async () => {
    client.verify.mockResolvedValue({ ok: true });
    await service.confirm(user, record, proof);
    expect(client.verify).toHaveBeenCalledWith('tenant-a', {
      userId: 'user-a',
      action: 'TRANSFER',
      subjectId: 'tr-1',
      subjectVersion: '2026-12-22T10:00:00.000Z',
      ...proof,
    });
  });

  it.each([
    [{ ok: false, reason: 'WRONG_CODE', attemptsLeft: 1 }, 422, '1 attempt remaining'],
    [{ ok: false, reason: 'EXPIRED' }, 410, 'Send a new one'],
  ])('refuses %j', async (answer, status, message) => {
    client.verify.mockResolvedValue(answer);
    await expect(service.confirm(user, record, proof)).rejects.toMatchObject({
      status,
      message: expect.stringContaining(message) as string,
    });
  });

  it('refuses when auth-service cannot be reached', async () => {
    client.verify.mockRejectedValue(new Error('down'));
    await expect(service.confirm(user, record, proof)).rejects.toMatchObject({ status: 503 });
  });

  it('reports the send limit', async () => {
    client.start.mockResolvedValue({ ok: false, reason: 'LIMIT' });
    await expect(service.send(user, record, 'transfer TR-1')).rejects.toMatchObject({
      status: 429,
    });
  });

  it('asks for a code unless the company has turned codes off', async () => {
    await expect(service.confirmApproval(user, record, {})).rejects.toMatchObject({ status: 422 });
    inventorySettings.findUnique.mockResolvedValue(off);
    await service.confirmApproval(user, record, {});
    expect(client.verify).not.toHaveBeenCalled();
  });

  it('needs a code to turn codes off, and changes nothing without one', async () => {
    await expect(service.changeSetting(user, false, {})).rejects.toMatchObject({ status: 422 });
    client.verify.mockResolvedValue({ ok: false, reason: 'EXPIRED' });
    await expect(service.changeSetting(user, false, proof)).rejects.toMatchObject({ status: 410 });
    expect(inventorySettings.upsert).not.toHaveBeenCalled();

    client.verify.mockResolvedValue({ ok: true });
    await service.changeSetting(user, false, proof);
    expect(client.verify).toHaveBeenLastCalledWith(
      'tenant-a',
      expect.objectContaining({ action: 'APPROVAL_SETTING', subjectId: 'tenant-a' }),
    );
    expect(inventorySettings.upsert).toHaveBeenCalled();
  });

  it('turns codes back on without one', async () => {
    inventorySettings.findUnique.mockResolvedValue(off);
    await service.changeSetting(user, true, {});
    expect(client.verify).not.toHaveBeenCalled();
    expect(inventorySettings.upsert).toHaveBeenCalled();
  });
});
