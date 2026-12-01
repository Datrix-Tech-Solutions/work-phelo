import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { RequestUser } from '@work-phelo/types';
import { Prisma, ProjectClientSource } from '../../prisma/generated/client';
import { PrismaService } from '../prisma/prisma.service';
import { HR_PERMISSION_DENY_MESSAGE } from '../auth/access-scope';
import { ProjectAccountingClient } from '../projects/billing/project-accounting.client';
import { timeAccess } from './time-access';
import { toDayKey, toDbDate } from './time-days';
import {
  RaiseTimeInvoiceDto,
  ReserveTimeInvoiceDto,
} from './dto/time-invoice.dto';

const WITH_LINES = {
  lines: { orderBy: { position: 'asc' } },
} satisfies Prisma.TimeInvoiceInclude;

type InvoiceWithLines = Prisma.TimeInvoiceGetPayload<{
  include: typeof WITH_LINES;
}>;

const serialize = (invoice: InvoiceWithLines) => ({
  id: invoice.id,
  number: invoice.number,
  client: {
    id: invoice.clientId,
    name: invoice.clientName,
    source: invoice.clientSource,
  },
  issueDate: toDayKey(invoice.issueDate),
  dueDate: toDayKey(invoice.dueDate),
  currency: invoice.currency,
  lines: invoice.lines.map((line) => ({
    programmeId: line.programmeId,
    name: line.name,
    amount: Number(line.amount),
  })),
  /** What Accounting last reported about it. */
  state: invoice.state,
  createdAt: invoice.createdAt.toISOString(),
});

const NUMBER_TAKEN = 'That invoice number is already used';
const cents = (n: number) => Math.round(n * 100);

const isDuplicate = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === 'P2002';

/**
 * Invoices raised from Time Sheet. As with project management's, the invoice is a draft transaction in
 * Accounting: a project management client's is raised from here under the Project Billing source, a
 * marketing client's through marketing. This keeps its number, dates and lines.
 */
@Injectable()
export class TimeInvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounting: ProjectAccountingClient,
  ) {}

  private assertCanRaise(user: RequestUser) {
    if (!timeAccess.createInvoices(user)) {
      throw new ForbiddenException(HR_PERMISSION_DENY_MESSAGE);
    }
  }

  private async projectClient(tenantId: string, clientId: string) {
    const client = await this.prisma.projectClient.findFirst({
      where: { id: clientId, tenantId },
    });
    if (!client) {
      throw new NotFoundException(
        'Only clients from project management can be invoiced here. A marketing client is invoiced through marketing.',
      );
    }
    return client;
  }

  /** Everything with the finances permission; otherwise those wholly for programmes you manage. */
  async findAll(tenantId: string, user: RequestUser) {
    const everything =
      timeAccess.seeFinances(user) || timeAccess.createInvoices(user);
    const actor = everything
      ? null
      : await this.prisma.employee.findFirst({
          where: { tenantId, userId: user.id },
          select: { id: true },
        });
    if (!everything && !actor) return [];
    const invoices = await this.prisma.timeInvoice.findMany({
      where: {
        tenantId,
        // One still on its way to Accounting isn't an invoice yet.
        transactionId: { not: null },
        ...(actor
          ? { lines: { every: { programme: { managerId: actor.id } } } }
          : {}),
      },
      include: WITH_LINES,
      orderBy: { createdAt: 'asc' },
    });
    return invoices.map(serialize);
  }

  /** What the invoice form offers for a client, and whether Accounting is set up to take it. */
  async options(tenantId: string, user: RequestUser, clientId: string) {
    this.assertCanRaise(user);
    const client = await this.projectClient(tenantId, clientId);
    const entityTypeId = client.accountingEntityTypeId;
    if (!this.accounting.isConfigured()) {
      return {
        ready: false,
        reason: 'NOT_CONFIGURED',
        message: 'Accounting is not connected',
        baseCurrency: null,
        entityTypes: [],
        transactionTypes: [],
        entityTypeId,
      };
    }
    const options = await this.accounting.getOptions(tenantId, user.id);
    return { ...options, entityTypeId };
  }

  private find(tenantId: string, id: string) {
    return this.prisma.timeInvoice.findFirst({
      where: { id, tenantId },
      include: WITH_LINES,
    });
  }

  /** Raises an invoice for a project management client in Accounting, as a draft. */
  async raise(tenantId: string, user: RequestUser, dto: RaiseTimeInvoiceDto) {
    this.assertCanRaise(user);
    const existing = await this.find(tenantId, dto.submissionId);
    if (existing?.transactionId) return serialize(existing);

    const client = await this.projectClient(tenantId, dto.clientId);
    if (!client.accountingEntityId && !dto.entityTypeId) {
      throw new BadRequestException(
        "Choose an entity type for the client's first invoice",
      );
    }
    if (!this.accounting.isConfigured()) {
      throw new BadRequestException('Accounting is not connected');
    }

    // The invoice takes its number before it is sent, so two can't be sent under one.
    let invoice = existing;
    if (!invoice) {
      const options = await this.accounting.getOptions(tenantId, user.id);
      invoice = await this.hold(
        tenantId,
        user,
        dto,
        ProjectClientSource.PROJECT,
        options.baseCurrency ?? 'GHS',
      );
    }

    const names = invoice.lines.map((l) => l.name).join(', ');
    let created: Awaited<
      ReturnType<ProjectAccountingClient['createTransaction']>
    >;
    try {
      // Accounting treats the key as a retry of the same invoice, so a second send changes nothing.
      created = await this.accounting.createTransaction(
        {
          tenantId,
          idempotencyKey: `time-invoice:${client.id}:${invoice.id}`,
          externalRef: client.id,
          entityName: client.name,
          ...(client.accountingEntityId
            ? { entityId: client.accountingEntityId }
            : { entityTypeId: dto.entityTypeId }),
          transactionTypeId: dto.transactionTypeId,
          amount: Number(invoice.amount),
          description: (
            dto.description?.trim() || `${invoice.number}: ${names}`
          ).slice(0, 500),
        },
        user.id,
      );
    } catch (error) {
      // The number is freed. Sending the same submission again reaches the same transaction.
      await this.release(tenantId, invoice.id);
      throw error;
    }

    if (!client.accountingEntityId) {
      await this.prisma.projectClient.updateMany({
        where: { id: client.id, tenantId, accountingEntityId: null },
        data: {
          accountingEntityId: created.entityId,
          accountingEntityTypeId: created.entityTypeId,
        },
      });
    }
    const saved = await this.prisma.timeInvoice.update({
      where: { id: invoice.id },
      data: { transactionId: created.transactionId, state: created.state },
      include: WITH_LINES,
    });
    return serialize(saved);
  }

  /** Holds a marketing client's invoice while marketing sends it to Accounting. */
  async reserve(
    tenantId: string,
    user: RequestUser,
    dto: ReserveTimeInvoiceDto,
  ) {
    this.assertCanRaise(user);
    const existing = await this.find(tenantId, dto.submissionId);
    if (existing) return serialize(existing);
    return serialize(
      await this.hold(
        tenantId,
        user,
        dto,
        ProjectClientSource.MARKETING,
        dto.currency,
      ),
    );
  }

  /** Marketing sent it: keeps the Accounting transaction it became. */
  async confirm(
    tenantId: string,
    user: RequestUser,
    id: string,
    transactionId: string,
  ) {
    this.assertCanRaise(user);
    await this.prisma.timeInvoice.updateMany({
      where: {
        id,
        tenantId,
        clientSource: ProjectClientSource.MARKETING,
        transactionId: null,
      },
      data: { transactionId },
    });
    const invoice = await this.find(tenantId, id);
    if (!invoice) throw new NotFoundException('Invoice not found');
    return serialize(invoice);
  }

  /** It never reached Accounting, so its number is freed. */
  async cancel(tenantId: string, user: RequestUser, id: string) {
    this.assertCanRaise(user);
    await this.release(tenantId, id);
  }

  private async release(tenantId: string, id: string) {
    await this.prisma.timeInvoice.deleteMany({
      where: { id, tenantId, transactionId: null },
    });
  }

  private async hold(
    tenantId: string,
    user: RequestUser,
    dto: RaiseTimeInvoiceDto | ReserveTimeInvoiceDto,
    clientSource: ProjectClientSource,
    currency: string,
  ) {
    if (dto.dueDate < dto.issueDate) {
      throw new BadRequestException('The due date is before the issue date');
    }
    const programmes = await this.prisma.timeProgramme.findMany({
      where: {
        tenantId,
        clientId: dto.clientId,
        clientSource,
        id: { in: dto.lines.map((l) => l.programmeId) },
      },
      select: { id: true, name: true, clientName: true },
    });
    const names = new Map(programmes.map((p) => [p.id, p.name]));
    if (dto.lines.some((l) => !names.has(l.programmeId))) {
      throw new BadRequestException(
        'Every line must be for one of this client’s projects',
      );
    }
    const taken = await this.prisma.timeInvoice.findFirst({
      where: {
        tenantId,
        number: { equals: dto.number, mode: 'insensitive' },
      },
      select: { id: true },
    });
    if (taken) throw new BadRequestException(NUMBER_TAKEN);

    const total = dto.lines.reduce((sum, l) => sum + cents(l.amount), 0);
    try {
      return await this.prisma.timeInvoice.create({
        data: {
          id: dto.submissionId,
          tenantId,
          number: dto.number,
          clientId: dto.clientId,
          clientName: programmes[0].clientName ?? '',
          clientSource,
          issueDate: toDbDate(dto.issueDate),
          dueDate: toDbDate(dto.dueDate),
          currency,
          amount: total / 100,
          createdByUserId: user.id,
          lines: {
            create: dto.lines.map((line, position) => ({
              tenantId,
              programmeId: line.programmeId,
              name: names.get(line.programmeId) as string,
              amount: line.amount,
              position,
            })),
          },
        },
        include: WITH_LINES,
      });
    } catch (error) {
      if (!isDuplicate(error)) throw error;
      // Either this submission arriving twice at once, or the number going to another.
      const again = await this.find(tenantId, dto.submissionId);
      if (again) return again;
      throw new BadRequestException(NUMBER_TAKEN);
    }
  }
}
