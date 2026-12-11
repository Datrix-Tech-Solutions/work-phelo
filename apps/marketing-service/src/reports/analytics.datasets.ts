import {
  REPORT_ROW_CAP,
  ReportDataset,
  ReportPeriod,
  ReportRow,
  dateRange,
  humanizeEnum,
  label,
} from '@work-phelo/report-engine';
import { RequestUser } from '@work-phelo/types';
import { MarketingCrmSettingsPermission as P } from '../crm-settings/crm-settings.permissions';
import { PrismaService } from '../prisma/prisma.service';

/** What a loader reads with: the database, who is asking, and a way to name sales reps. */
export interface AnalyticsSource {
  prisma: PrismaService;
  user: RequestUser;
  namesFor: (
    tenantId: string,
    userIds: string[],
  ) => Promise<Map<string, string>>;
}

export type AnalyticsDataset = ReportDataset<AnalyticsSource>;

/** The user directory answers for this many people at a time. */
const NAMES_PER_CALL = 50;
const UNKNOWN_USER = 'Unknown user';

// The same rule as the Marketing lists: without view-all, only your own records.
const canViewAll = ({ user }: AnalyticsSource, permission: string) =>
  user.role === 'SUPER_ADMIN' ||
  user.role === 'TENANT_ADMIN' ||
  user.permissions.includes(permission);

const assignedScope = (source: AnalyticsSource, permission: string) =>
  canViewAll(source, permission) ? {} : { assignedUserId: source.user.id };

/**
 * Interactions and follow-ups belong to whoever holds the record they're on: the client once
 * there is one, the prospect until then.
 */
const activityScope = (source: AnalyticsSource, permission: string) => {
  if (canViewAll(source, permission)) return {};
  const mine = { assignedUserId: source.user.id };
  return {
    OR: [{ client: { is: mine } }, { clientId: null, prospect: { is: mine } }],
  };
};

/** Fills in each row's rep from its `employeeId`. */
async function withNames(
  source: AnalyticsSource,
  tenantId: string,
  field: string,
  rows: ReportRow[],
) {
  const ids = [
    ...new Set(
      rows.map((row) => row.employeeId).filter((id) => typeof id === 'string'),
    ),
  ] as string[];
  const names = new Map<string, string>();
  for (let i = 0; i < ids.length; i += NAMES_PER_CALL) {
    const found = await source.namesFor(
      tenantId,
      ids.slice(i, i + NAMES_PER_CALL),
    );
    for (const [id, name] of found) names.set(id, name);
  }
  return rows.map((row) => ({
    ...row,
    [field]: names.get(row.employeeId as string) ?? UNKNOWN_USER,
  }));
}

const byId = (items: { id: string; name: string }[]) =>
  new Map(items.map((item) => [item.id, item.name]));

/** Archived options are included, as older records still point at them. */
const settingNames = async ({ prisma }: AnalyticsSource, tenantId: string) =>
  byId(
    await prisma.marketingCrmSettingOption.findMany({
      where: { tenantId },
      select: { id: true, name: true },
    }),
  );

const stageNames = async ({ prisma }: AnalyticsSource, tenantId: string) =>
  byId(
    await prisma.marketingPipelineStage.findMany({
      where: { tenantId },
      select: { id: true, name: true },
    }),
  );

const money = (value: { toString(): string } | null) =>
  value === null ? null : Number(value);

const prospectsDataset: AnalyticsDataset = {
  key: 'marketing.prospects',
  label: 'Prospects',
  description: 'Prospects by pipeline stage, business type, source and rep.',
  dateField: 'createdOn',
  employeeField: 'rep',
  personLabel: 'Rep',
  fields: [
    { key: 'company', label: 'Company', kind: 'text' },
    { key: 'pipelineStage', label: 'Pipeline stage', kind: 'category' },
    { key: 'businessType', label: 'Business type', kind: 'category' },
    { key: 'source', label: 'Source', kind: 'category' },
    { key: 'rep', label: 'Rep', kind: 'category' },
    { key: 'location', label: 'Location', kind: 'category' },
    { key: 'status', label: 'Status', kind: 'category' },
    { key: 'createdOn', label: 'Created on', kind: 'date' },
  ],
  async load(source, tenantId, period) {
    const createdAt = dateRange(period);
    const [prospects, settings, stages] = await Promise.all([
      source.prisma.marketingProspect.findMany({
        where: {
          tenantId,
          ...assignedScope(source, P.PROSPECTS_VIEW_ALL),
          ...(createdAt ? { createdAt } : {}),
        },
        take: REPORT_ROW_CAP,
        select: {
          companyName: true,
          businessTypeId: true,
          sourceTypeId: true,
          pipelineStageId: true,
          assignedUserId: true,
          locationLabel: true,
          createdAt: true,
          client: { select: { id: true } },
        },
      }),
      settingNames(source, tenantId),
      stageNames(source, tenantId),
    ]);

    return withNames(
      source,
      tenantId,
      'rep',
      prospects.map((p) => ({
        employeeId: p.assignedUserId,
        company: p.companyName,
        pipelineStage: label(stages.get(p.pipelineStageId)),
        businessType: label(settings.get(p.businessTypeId)),
        source: label(settings.get(p.sourceTypeId)),
        location: label(p.locationLabel),
        status: p.client ? 'Converted to client' : 'Open',
        createdOn: p.createdAt,
      })),
    );
  },
};

const pipelineDataset: AnalyticsDataset = {
  key: 'marketing.pipeline',
  label: 'Pipeline value',
  description:
    'Products open prospects are considering, by value, stage and expected close date.',
  dateField: 'expectedCloseDate',
  employeeField: 'rep',
  personLabel: 'Rep',
  fields: [
    { key: 'company', label: 'Company', kind: 'text' },
    { key: 'product', label: 'Product', kind: 'category' },
    { key: 'pipelineStage', label: 'Pipeline stage', kind: 'category' },
    { key: 'businessType', label: 'Business type', kind: 'category' },
    { key: 'source', label: 'Source', kind: 'category' },
    { key: 'rep', label: 'Rep', kind: 'category' },
    { key: 'expectedCloseDate', label: 'Expected close date', kind: 'date' },
    { key: 'addedOn', label: 'Added on', kind: 'date' },
    { key: 'expectedValue', label: 'Expected value', kind: 'number' },
    { key: 'achievedValue', label: 'Achieved value', kind: 'number' },
    { key: 'commissionAmount', label: 'Commission', kind: 'number' },
  ],
  async load(source, tenantId, period) {
    const expectedCloseDate = dateRange(period);
    const [lines, settings, stages] = await Promise.all([
      source.prisma.marketingProspectProduct.findMany({
        where: {
          tenantId,
          // Converted prospects are clients now, so they have left the pipeline.
          prospect: {
            tenantId,
            client: { is: null },
            ...assignedScope(source, P.PROSPECTS_VIEW_ALL),
          },
          ...(expectedCloseDate ? { expectedCloseDate } : {}),
        },
        take: REPORT_ROW_CAP,
        select: {
          productId: true,
          expectedValue: true,
          achievedValue: true,
          commissionAmount: true,
          expectedCloseDate: true,
          createdAt: true,
          prospect: {
            select: {
              companyName: true,
              businessTypeId: true,
              sourceTypeId: true,
              pipelineStageId: true,
              assignedUserId: true,
            },
          },
        },
      }),
      settingNames(source, tenantId),
      stageNames(source, tenantId),
    ]);

    return withNames(
      source,
      tenantId,
      'rep',
      lines.map((line) => ({
        employeeId: line.prospect.assignedUserId,
        company: line.prospect.companyName,
        product: label(settings.get(line.productId)),
        pipelineStage: label(stages.get(line.prospect.pipelineStageId)),
        businessType: label(settings.get(line.prospect.businessTypeId)),
        source: label(settings.get(line.prospect.sourceTypeId)),
        expectedCloseDate: line.expectedCloseDate,
        addedOn: line.createdAt,
        expectedValue: money(line.expectedValue),
        achievedValue: money(line.achievedValue),
        commissionAmount: money(line.commissionAmount),
      })),
    );
  },
};

/** A converted client has been one since conversion; others since they were added. */
const clientSince = (period: ReportPeriod) => {
  const range = dateRange(period);
  return range
    ? { OR: [{ convertedAt: range }, { convertedAt: null, createdAt: range }] }
    : {};
};

const clientsDataset: AnalyticsDataset = {
  key: 'marketing.clients',
  label: 'Clients',
  description: 'Clients by business type, source, rep and when they joined.',
  dateField: 'clientSince',
  employeeField: 'rep',
  personLabel: 'Rep',
  fields: [
    { key: 'company', label: 'Company', kind: 'text' },
    { key: 'businessType', label: 'Business type', kind: 'category' },
    { key: 'source', label: 'Source', kind: 'category' },
    { key: 'rep', label: 'Rep', kind: 'category' },
    { key: 'location', label: 'Location', kind: 'category' },
    { key: 'billing', label: 'Billing', kind: 'category' },
    { key: 'origin', label: 'How they joined', kind: 'category' },
    { key: 'clientSince', label: 'Client since', kind: 'date' },
  ],
  async load(source, tenantId, period) {
    const [clients, settings] = await Promise.all([
      source.prisma.marketingClient.findMany({
        where: {
          tenantId,
          ...assignedScope(source, P.CLIENTS_VIEW_ALL),
          ...clientSince(period),
        },
        take: REPORT_ROW_CAP,
        select: {
          companyName: true,
          businessTypeId: true,
          sourceTypeId: true,
          assignedUserId: true,
          locationLabel: true,
          isBillable: true,
          convertedFromProspectId: true,
          convertedAt: true,
          createdAt: true,
        },
      }),
      settingNames(source, tenantId),
    ]);

    return withNames(
      source,
      tenantId,
      'rep',
      clients.map((c) => ({
        employeeId: c.assignedUserId,
        company: c.companyName,
        businessType: label(settings.get(c.businessTypeId)),
        source: label(settings.get(c.sourceTypeId)),
        location: label(c.locationLabel),
        billing: c.isBillable ? 'Billable' : 'Not billable',
        origin: c.convertedFromProspectId
          ? 'Converted from prospect'
          : 'Added directly',
        clientSince: c.convertedAt ?? c.createdAt,
      })),
    );
  },
};

/** The company an activity is about, and who holds that record. */
const activityRecord = {
  client: { select: { companyName: true, assignedUserId: true } },
  prospect: { select: { companyName: true, assignedUserId: true } },
} as const;

type ActivityRecord = { companyName: string; assignedUserId: string } | null;

const interactionsDataset: AnalyticsDataset = {
  key: 'marketing.interactions',
  label: 'Interactions',
  description:
    'Calls, visits and other contact logged with prospects and clients.',
  dateField: 'occurredOn',
  employeeField: 'loggedBy',
  personLabel: 'Logged by',
  fields: [
    { key: 'company', label: 'Company', kind: 'text' },
    { key: 'relationship', label: 'With', kind: 'category' },
    { key: 'medium', label: 'Medium', kind: 'category' },
    { key: 'loggedBy', label: 'Logged by', kind: 'category' },
    { key: 'decisionMaker', label: 'Decision maker', kind: 'category' },
    { key: 'occurredOn', label: 'Date', kind: 'date' },
  ],
  async load(source, tenantId, period) {
    const occurredAt = dateRange(period);
    const [interactions, settings] = await Promise.all([
      source.prisma.marketingProspectInteraction.findMany({
        where: {
          tenantId,
          ...activityScope(source, P.PROSPECT_INTERACTIONS_VIEW_ALL),
          ...(occurredAt ? { occurredAt } : {}),
        },
        take: REPORT_ROW_CAP,
        orderBy: { occurredAt: 'desc' },
        select: {
          interactionMediumId: true,
          occurredAt: true,
          decisionMakerInvolved: true,
          createdByUserId: true,
          ...activityRecord,
        },
      }),
      settingNames(source, tenantId),
    ]);

    return withNames(
      source,
      tenantId,
      'loggedBy',
      interactions.map((i) => {
        const client = i.client as ActivityRecord;
        const record = client ?? (i.prospect as ActivityRecord);
        return {
          employeeId: i.createdByUserId,
          company: label(record?.companyName),
          relationship: client ? 'Client' : 'Prospect',
          medium: label(settings.get(i.interactionMediumId)),
          decisionMaker: i.decisionMakerInvolved ? 'Involved' : 'Not involved',
          occurredOn: i.occurredAt,
        };
      }),
    );
  },
};

const followUpsDataset: AnalyticsDataset = {
  key: 'marketing.followUps',
  label: 'Follow-ups',
  description: 'Follow-ups that were set, by status, rep and due date.',
  dateField: 'dueOn',
  employeeField: 'rep',
  personLabel: 'Rep',
  fields: [
    { key: 'company', label: 'Company', kind: 'text' },
    { key: 'relationship', label: 'With', kind: 'category' },
    { key: 'status', label: 'Status', kind: 'category' },
    { key: 'timeliness', label: 'Timeliness', kind: 'category' },
    { key: 'rep', label: 'Rep', kind: 'category' },
    { key: 'dueOn', label: 'Due on', kind: 'date' },
    { key: 'completedOn', label: 'Completed on', kind: 'date' },
  ],
  async load(source, tenantId, period) {
    const dueAt = dateRange(period);
    const followUps = await source.prisma.marketingProspectFollowUp.findMany({
      where: {
        tenantId,
        ...activityScope(source, P.FOLLOW_UPS_VIEW_ALL),
        ...(dueAt ? { dueAt } : {}),
      },
      take: REPORT_ROW_CAP,
      orderBy: { dueAt: 'desc' },
      select: {
        status: true,
        dueAt: true,
        completedAt: true,
        ...activityRecord,
      },
    });

    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    return withNames(
      source,
      tenantId,
      'rep',
      followUps.map((f) => {
        const client = f.client as ActivityRecord;
        const record = client ?? (f.prospect as ActivityRecord);
        return {
          employeeId: record?.assignedUserId ?? null,
          company: label(record?.companyName),
          relationship: client ? 'Client' : 'Prospect',
          status: humanizeEnum(f.status),
          // Anything no longer pending has nothing left to be late for.
          timeliness:
            f.status !== 'PENDING'
              ? 'Closed'
              : f.dueAt < today
                ? 'Overdue'
                : 'Upcoming',
          dueOn: f.dueAt,
          completedOn: f.completedAt,
        };
      }),
    );
  },
};

export const ANALYTICS_DATASETS: readonly AnalyticsDataset[] = [
  prospectsDataset,
  pipelineDataset,
  clientsDataset,
  interactionsDataset,
  followUpsDataset,
];
