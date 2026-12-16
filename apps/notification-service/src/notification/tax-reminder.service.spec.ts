import { TaxReminderService } from './tax-reminder.service';

const tax = (taxTypeId: string) => ({
  taxTypeId,
  code: 'VAT',
  name: 'Value Added Tax',
  periodStart: '2026-09-01',
  periodEnd: '2026-09-30',
  dueDate: '2026-10-15',
  dueToday: false,
  currency: 'GHS',
  amount: '3000.00',
});

const dto = {
  tenantId: 't1',
  tenantName: 'Acme',
  tenantSlug: 'acme',
  recipients: [{ userId: 'u1', email: 'a@x.test', firstName: 'Ama' }],
  taxes: [tax('a'), tax('b')],
};

function build(alreadySent = false) {
  const email = { sendTaxReminderEmail: jest.fn().mockResolvedValue(true) };
  const inApp = { create: jest.fn() };
  const prisma = {
    notificationLog: {
      findFirst: jest.fn().mockResolvedValue(alreadySent ? { id: 'l' } : null),
      create: jest.fn(),
    },
  };
  const service = new TaxReminderService(
    email as never,
    inApp as never,
    prisma as never,
  );
  return { service, email, inApp };
}

describe('TaxReminderService', () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
  });

  it('notifies in the app but sends no email unless switched on', async () => {
    delete process.env.TAX_REMINDER_EMAILS_ENABLED;
    const { service, email, inApp } = build();
    await service.deliver(dto);
    expect(inApp.create).toHaveBeenCalledTimes(2);
    expect(email.sendTaxReminderEmail).not.toHaveBeenCalled();
  });

  it('puts the taxes of one stage in a single email', async () => {
    process.env.TAX_REMINDER_EMAILS_ENABLED = 'true';
    const { service, email } = build();
    expect(await service.deliver(dto)).toEqual({ emails: 1 });
    expect(email.sendTaxReminderEmail).toHaveBeenCalledTimes(1);
  });

  it('does not email the same reminder twice', async () => {
    process.env.TAX_REMINDER_EMAILS_ENABLED = 'true';
    const { service, email } = build(true);
    await service.deliver(dto);
    expect(email.sendTaxReminderEmail).not.toHaveBeenCalled();
  });
});
