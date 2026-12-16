export type TenantModuleConfig = Record<string, boolean>;
export type TenantFeatureConfig = Record<string, Record<string, boolean>>;

export type PermissionResourceLike = {
  name: string;
  module: string;
};

export type PermissionResourceWithId = PermissionResourceLike & {
  id?: string;
};

export type TenantEntitlementConfig = {
  moduleConfig?: TenantModuleConfig | null;
  featureConfig?: TenantFeatureConfig | null;
};

type ResourceEntitlement = {
  moduleKey: string;
  featurePath?: readonly [string, string];
};

const ALWAYS_ENABLED_MODULES = new Set(['AUTH']);

const RESOURCE_ENTITLEMENTS: Record<string, ResourceEntitlement> = {
  'recruitment.vacancies': {
    moduleKey: 'hr',
    featurePath: ['hr', 'recruitment'],
  },
  'recruitment.candidates': {
    moduleKey: 'hr',
    featurePath: ['hr', 'recruitment'],
  },
  'recruitment.settings': {
    moduleKey: 'hr',
    featurePath: ['hr', 'recruitment'],
  },
  'timesheet.entries': {
    moduleKey: 'hr',
    featurePath: ['hr', 'timesheet'],
  },
  'timesheet.locks': {
    moduleKey: 'hr',
    featurePath: ['hr', 'timesheet'],
  },
  'timesheet.programmes': {
    moduleKey: 'hr',
    featurePath: ['hr', 'timesheet'],
  },
  'timesheet.finances': {
    moduleKey: 'hr',
    featurePath: ['hr', 'timesheet'],
  },
  'timesheet.approvals': {
    moduleKey: 'hr',
    featurePath: ['hr', 'timesheet'],
  },
  'marketing.crm-settings': {
    moduleKey: 'marketing',
  },
  'marketing.pipeline-stages': {
    moduleKey: 'marketing',
    featurePath: ['marketing', 'sales-crm'],
  },
  'marketing.products': {
    moduleKey: 'marketing',
    featurePath: ['marketing', 'sales-crm'],
  },
  'marketing.decision-makers': {
    moduleKey: 'marketing',
    featurePath: ['marketing', 'sales-crm'],
  },
  'marketing.source-types': {
    moduleKey: 'marketing',
    featurePath: ['marketing', 'sales-crm'],
  },
  'marketing.interaction-media': {
    moduleKey: 'marketing',
    featurePath: ['marketing', 'sales-crm'],
  },
  'marketing.business-types': {
    moduleKey: 'marketing',
    featurePath: ['marketing', 'sales-crm'],
  },
  'marketing.prospects': {
    moduleKey: 'marketing',
    featurePath: ['marketing', 'sales-crm'],
  },
  'marketing.prospects.all': {
    moduleKey: 'marketing',
    featurePath: ['marketing', 'sales-crm'],
  },
  'marketing.clients': {
    moduleKey: 'marketing',
    featurePath: ['marketing', 'sales-crm'],
  },
  'marketing.clients.all': {
    moduleKey: 'marketing',
    featurePath: ['marketing', 'sales-crm'],
  },
  'marketing.clients.billing': {
    moduleKey: 'marketing',
    featurePath: ['marketing', 'sales-crm'],
  },
  'marketing.dashboard': {
    moduleKey: 'marketing',
    featurePath: ['marketing', 'sales-crm'],
  },
  'marketing.targets': {
    moduleKey: 'marketing',
    featurePath: ['marketing', 'sales-crm'],
  },
  'marketing.targets.all': {
    moduleKey: 'marketing',
    featurePath: ['marketing', 'sales-crm'],
  },
  'marketing.prospects.interactions': {
    moduleKey: 'marketing',
    featurePath: ['marketing', 'sales-crm'],
  },
  'marketing.prospects.interactions.all': {
    moduleKey: 'marketing',
    featurePath: ['marketing', 'sales-crm'],
  },
  'marketing.follow-ups': {
    moduleKey: 'marketing',
    featurePath: ['marketing', 'sales-crm'],
  },
  'marketing.follow-ups.all': {
    moduleKey: 'marketing',
    featurePath: ['marketing', 'sales-crm'],
  },
  'marketing.fleet': {
    moduleKey: 'marketing',
    featurePath: ['marketing', 'transport'],
  },
  'marketing.requests': {
    moduleKey: 'marketing',
    featurePath: ['marketing', 'transport'],
  },
  'marketing.requests.all': {
    moduleKey: 'marketing',
    featurePath: ['marketing', 'transport'],
  },
  'marketing.appointments.all': {
    moduleKey: 'marketing',
  },
  'marketing.transport-officers': {
    moduleKey: 'marketing',
    featurePath: ['marketing', 'transport'],
  },
  'marketing.campaigns': {
    moduleKey: 'marketing',
    featurePath: ['marketing', 'campaign'],
  },
  'marketing.sms-sender-identities': {
    moduleKey: 'marketing',
    featurePath: ['marketing', 'campaign'],
  },
  'marketing.domains': {
    moduleKey: 'marketing',
    featurePath: ['marketing', 'campaign'],
  },
  'marketing.sms-wallet': {
    moduleKey: 'marketing',
    featurePath: ['marketing', 'campaign'],
  },
  'marketing.sms-credits': {
    moduleKey: 'marketing',
    featurePath: ['marketing', 'campaign'],
  },
  'operations.reinsurance.dashboard': {
    moduleKey: 'operations',
    featurePath: ['operations', 'reinsurance'],
  },
  'operations.reinsurance.accounting-operations': {
    moduleKey: 'operations',
    featurePath: ['operations', 'reinsurance'],
  },
  'operations.reinsurance.placements': {
    moduleKey: 'operations',
    featurePath: ['operations', 'reinsurance'],
  },
  'operations.reinsurance.facultative-offers.create-offer': {
    moduleKey: 'operations',
    featurePath: ['operations', 'reinsurance'],
  },
  'operations.reinsurance.facultative-offers.edit-offer': {
    moduleKey: 'operations',
    featurePath: ['operations', 'reinsurance'],
  },
  'operations.reinsurance.facultative-offers.partial-edit': {
    moduleKey: 'operations',
    featurePath: ['operations', 'reinsurance'],
  },
  'operations.reinsurance.facultative-offers.reopen-offer': {
    moduleKey: 'operations',
    featurePath: ['operations', 'reinsurance'],
  },
  'operations.reinsurance.facultative-offers.force-close': {
    moduleKey: 'operations',
    featurePath: ['operations', 'reinsurance'],
  },
  'operations.reinsurance.facultative-offers.endorse-offer': {
    moduleKey: 'operations',
    featurePath: ['operations', 'reinsurance'],
  },
  'operations.reinsurance.facultative-offers.archive-offer': {
    moduleKey: 'operations',
    featurePath: ['operations', 'reinsurance'],
  },
  'operations.reinsurance.premiums.receive-from-cedant': {
    moduleKey: 'operations',
    featurePath: ['operations', 'reinsurance'],
  },
  'operations.reinsurance.premiums.disburse-to-reinsurer': {
    moduleKey: 'operations',
    featurePath: ['operations', 'reinsurance'],
  },
  'operations.reinsurance.premiums.reverse-payment': {
    moduleKey: 'operations',
    featurePath: ['operations', 'reinsurance'],
  },
  'operations.reinsurance.counterparties': {
    moduleKey: 'operations',
    featurePath: ['operations', 'reinsurance'],
  },
  'operations.reinsurance.claims': {
    moduleKey: 'operations',
    featurePath: ['operations', 'reinsurance'],
  },
  'operations.reinsurance.claims.add-claim': {
    moduleKey: 'operations',
    featurePath: ['operations', 'reinsurance'],
  },
  'operations.reinsurance.claims.create-notification': {
    moduleKey: 'operations',
    featurePath: ['operations', 'reinsurance'],
  },
  'operations.reinsurance.claims.record-recovery': {
    moduleKey: 'operations',
    featurePath: ['operations', 'reinsurance'],
  },
  'operations.reinsurance.claims.void-claim': {
    moduleKey: 'operations',
    featurePath: ['operations', 'reinsurance'],
  },
  'operations.reinsurance.email': {
    moduleKey: 'operations',
    featurePath: ['operations', 'reinsurance'],
  },
  'operations.reinsurance.email-settings': {
    moduleKey: 'operations',
    featurePath: ['operations', 'reinsurance'],
  },
  'operations.reinsurance.reports': {
    moduleKey: 'operations',
    featurePath: ['operations', 'reinsurance'],
  },
  'operations.reinsurance.settings': {
    moduleKey: 'operations',
    featurePath: ['operations', 'reinsurance'],
  },
  'operations.reinsurance.taxes-levies': {
    moduleKey: 'operations',
    featurePath: ['operations', 'reinsurance'],
  },
};

function moduleKeyForResource(resource: PermissionResourceLike): string {
  const explicit = RESOURCE_ENTITLEMENTS[resource.name]?.moduleKey;
  if (explicit) return explicit;
  return resource.module.toLowerCase();
}

export function isTenantAdminManagedResource(
  resource: PermissionResourceLike,
): boolean {
  return ALWAYS_ENABLED_MODULES.has(resource.module);
}

export function isResourceEnabledForTenant(
  resource: PermissionResourceLike,
  config: TenantEntitlementConfig,
): boolean {
  if (ALWAYS_ENABLED_MODULES.has(resource.module)) return true;

  const moduleKey = moduleKeyForResource(resource);
  const moduleEnabled = config.moduleConfig?.[moduleKey] === true;
  if (!moduleEnabled) return false;

  const featurePath = RESOURCE_ENTITLEMENTS[resource.name]?.featurePath;
  if (!featurePath) return true;

  const [featureModule, featureKey] = featurePath;
  return config.featureConfig?.[featureModule]?.[featureKey] === true;
}
