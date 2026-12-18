'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Users } from 'lucide-react';
import { Button } from '@/components/atoms/Button';
import { ModuleIcons, MODULE_COLORS } from '@/components/atoms/icons';
import { SegmentedToggle } from '@/components/atoms/SegmentedToggle';
import { Toggle } from '@/components/atoms/Toggle';
import { useTenantSmsCreditRequests } from '@/hooks/marketing/useTenantSmsConfig';
import {
  useTenantModuleUserCounts,
  useUpdateFeatures,
  useUpdateModules,
} from '@/hooks/useModuleConfig';
import { useToast } from '@/hooks/useToast';
import { apiErrorMessage } from '@/lib/apiError';
import { DEFAULT_MODULES, type Module, type ModuleOption } from '@/lib/ModuleDefaults';
import { cardClass, cn, frostedAvatarStyle } from '@/lib/utils';
import type { Tenant } from '@/types/tenant';
import { TenantProjectsLabel } from './TenantProjectsLabel';
import { TenantSmsSenderIds } from './TenantSmsSenderIds';
import { TenantSmsWallet } from './TenantSmsWallet';

type Features = Record<string, Record<string, boolean>>;

/** Switches flipped but not yet saved, kept apart so the saved values can refresh underneath. */
interface Draft {
  modules: Record<string, boolean>;
  features: Features;
}

const NO_DRAFT: Draft = { modules: {}, features: {} };

/** An icon drawn like an initials Avatar: a frosted disc of the colour with a white mark. */
function AvatarIcon({ name, color }: { name: string; color: string }) {
  const Icon = ModuleIcons[name as keyof typeof ModuleIcons] ?? Users;
  return (
    <div
      className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 text-white backdrop-blur-sm border border-white/30"
      style={frostedAvatarStyle(color)}
    >
      <Icon className="w-4.5 h-4.5" />
    </div>
  );
}

export function TenantModuleConfigurationTab({ tenant }: { tenant: Tenant }) {
  const tenantId = tenant.id;
  const toast = useToast();
  const queryClient = useQueryClient();
  const updateModules = useUpdateModules(tenantId);
  const updateFeatures = useUpdateFeatures(tenantId);
  const { data: userCounts } = useTenantModuleUserCounts(tenantId);
  /** Nothing until loaded, and nothing for a module without a count. */
  const usersLabel = (key: string) => {
    const count = userCounts?.[key];
    return count === undefined ? undefined : `${count} ${count === 1 ? 'user' : 'users'}`;
  };

  const [selectedKey, setSelectedKey] = useState(DEFAULT_MODULES[0].key);
  const [draft, setDraft] = useState<Draft>(NO_DRAFT);
  const [isSaving, setIsSaving] = useState(false);

  const savedModule = (key: string) => tenant.moduleConfig?.[key] ?? false;
  const savedFeature = (key: string, option: string) =>
    tenant.featureConfig?.[key]?.[option] ?? false;
  const isOn = (key: string) => draft.modules[key] ?? savedModule(key);
  const isFeatureOn = (key: string, option: string) =>
    draft.features[key]?.[option] ?? savedFeature(key, option);

  const options = (module: Module) => module.options ?? [];
  const enabledCount = (module: Module) =>
    options(module).filter((o) => isFeatureOn(module.key, o.key)).length;
  const moduleChanged = (key: string) => isOn(key) !== savedModule(key);
  /** Features of a module that is off are not saved, so they do not count as changes. */
  const changedFeatures = (module: Module) =>
    isOn(module.key)
      ? options(module).filter(
          (o) => isFeatureOn(module.key, o.key) !== savedFeature(module.key, o.key),
        )
      : [];
  const changesIn = (module: Module) =>
    Number(moduleChanged(module.key)) + changedFeatures(module).length;

  const changeCount = DEFAULT_MODULES.reduce((sum, m) => sum + changesIn(m), 0);
  /** Only modules being changed are checked, so an untouched one never blocks a save. */
  const isInvalid = (module: Module) =>
    changesIn(module) > 0 &&
    isOn(module.key) &&
    options(module).length > 0 &&
    enabledCount(module) === 0;
  const hasErrors = DEFAULT_MODULES.some(isInvalid);

  const setModule = (key: string, enabled: boolean) =>
    setDraft((d) => ({ ...d, modules: { ...d.modules, [key]: enabled } }));
  const setFeatures = (key: string, values: Record<string, boolean>) =>
    setDraft((d) => ({
      ...d,
      features: { ...d.features, [key]: { ...d.features[key], ...values } },
    }));
  const setAll = (module: Module, enabled: boolean) =>
    setFeatures(module.key, Object.fromEntries(options(module).map((o) => [o.key, enabled])));

  async function handleSave() {
    const invalid = DEFAULT_MODULES.find(isInvalid);
    if (invalid) {
      setSelectedKey(invalid.key);
      return;
    }
    setIsSaving(true);
    try {
      // Modules go first: the server refuses features for a module that is switched off.
      const modules = Object.fromEntries(
        DEFAULT_MODULES.filter((m) => moduleChanged(m.key)).map((m) => [m.key, isOn(m.key)]),
      );
      if (Object.keys(modules).length > 0) await updateModules.mutateAsync(modules);

      for (const mod of DEFAULT_MODULES) {
        if (changedFeatures(mod).length === 0) continue;
        await updateFeatures.mutateAsync({
          module: mod.key,
          features: Object.fromEntries(
            options(mod).map((o) => [o.key, isFeatureOn(mod.key, o.key)]),
          ),
        });
      }

      await queryClient.invalidateQueries({ queryKey: ['tenant', tenantId] });
      setDraft(NO_DRAFT);
      queryClient.invalidateQueries({ queryKey: ['tenant-audit', tenantId] });
      toast.success('Module configuration saved');
    } catch (error) {
      toast.error(apiErrorMessage(error, 'Failed to save module configuration'));
    } finally {
      setIsSaving(false);
    }
  }

  const selected = DEFAULT_MODULES.find((m) => m.key === selectedKey) ?? DEFAULT_MODULES[0];

  return (
    <div className={cn('flex flex-col lg:flex-row items-start gap-5', changeCount > 0 && 'pb-24')}>
      <aside className="flex w-full lg:w-72 shrink-0 flex-col gap-2">
        {DEFAULT_MODULES.map((module) => {
          const active = module.key === selected.key;
          const color = MODULE_COLORS[module.key];
          return (
            <div
              key={module.key}
              style={{ '--tile-color': color } as React.CSSProperties}
              className={cardClass(
                cn(
                  'relative flex items-center gap-3 p-3 hover:border-(--tile-color)',
                  active && 'border-(--tile-color) ring-1 ring-(--tile-color)',
                  isInvalid(module) && 'border-red-400 ring-1 ring-red-400',
                ),
              )}
            >
              {/* Covers the card, so it selects the module without nesting the switch in a button. */}
              <button
                type="button"
                onClick={() => setSelectedKey(module.key)}
                aria-label={module.name}
                aria-pressed={active}
                className="absolute inset-0 rounded-[inherit] cursor-pointer"
              />
              <AvatarIcon name={module.key} color={color} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-gray-900">{module.name}</p>
                <p className="text-xs text-gray-500">
                  {module.comingSoon ? 'Coming soon' : isOn(module.key) ? 'Enabled' : 'Disabled'}
                  {options(module).length > 0 &&
                    ` · ${enabledCount(module)} of ${options(module).length} features`}
                </p>
                {usersLabel(module.key) && (
                  <p className="flex items-center gap-1 text-xs text-gray-500">
                    <Users className="h-3 w-3" />
                    {usersLabel(module.key)}
                  </p>
                )}
              </div>
              <span className="relative z-10">
                <Toggle
                  label={`Enable ${module.name}`}
                  enabled={isOn(module.key)}
                  onChange={(v) => setModule(module.key, v)}
                  disabled={isSaving || module.comingSoon}
                />
              </span>
            </div>
          );
        })}
      </aside>

      <ModulePanel
        key={selected.key}
        tenant={tenant}
        module={selected}
        users={usersLabel(selected.key)}
        isOn={isOn(selected.key)}
        isFeatureOn={(option) => isFeatureOn(selected.key, option)}
        onToggle={(v) => setModule(selected.key, v)}
        onFeatures={(values) => setFeatures(selected.key, values)}
        onSetAll={(v) => setAll(selected, v)}
        error={isInvalid(selected)}
        disabled={isSaving}
      />

      {changeCount > 0 && (
        <div
          className={cardClass(
            'fixed bottom-5 left-1/2 z-40 flex w-[92%] max-w-xl -translate-x-1/2 items-center justify-between gap-4 bg-white/90 px-4 py-3',
          )}
        >
          <div className="flex items-center gap-2 text-sm">
            <AlertTriangle
              className={cn('w-4 h-4', hasErrors ? 'text-red-500' : 'text-amber-500')}
            />
            <span className="font-medium text-gray-900">
              {changeCount} unsaved {changeCount === 1 ? 'change' : 'changes'}
            </span>
          </div>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setDraft(NO_DRAFT)}
              disabled={isSaving}
            >
              Discard
            </Button>
            <Button size="sm" onClick={handleSave} isLoading={isSaving} loadingText="Saving...">
              Save changes
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

interface ModulePanelProps {
  tenant: Tenant;
  module: Module;
  /** e.g. "12 users"; absent while loading. */
  users?: string;
  isOn: boolean;
  isFeatureOn: (option: string) => boolean;
  onToggle: (enabled: boolean) => void;
  onFeatures: (values: Record<string, boolean>) => void;
  onSetAll: (enabled: boolean) => void;
  error: boolean;
  disabled: boolean;
}

function ModulePanel({
  tenant,
  module,
  users,
  isOn,
  isFeatureOn,
  onToggle,
  onFeatures,
  onSetAll,
  error,
  disabled,
}: ModulePanelProps) {
  const color = MODULE_COLORS[module.key];
  const options: ModuleOption[] = module.options ?? [];
  const locked = disabled || !isOn;

  return (
    <section className="flex w-full min-w-0 flex-1 flex-col gap-4">
      <div className={cardClass('flex flex-col gap-3 p-4')}>
        <div className="flex items-center gap-3">
          <AvatarIcon name={module.key} color={color} />
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-gray-900">{module.name}</h2>
            <p className="text-xs text-gray-500">{module.description}</p>
          </div>
          {users && (
            <span className="flex shrink-0 items-center gap-1.5 text-sm font-semibold text-gray-700">
              <Users className="h-4 w-4 text-gray-400" />
              {users}
            </span>
          )}
          <Toggle
            label={`Enable ${module.name}`}
            enabled={isOn}
            onChange={onToggle}
            disabled={disabled || module.comingSoon}
          />
        </div>
        {module.comingSoon && (
          <p className="rounded-input bg-gray-100 px-3 py-2 text-xs text-gray-600">
            Coming soon. This module cannot be turned on yet.
          </p>
        )}
        {!isOn && !module.comingSoon && (
          <p className="rounded-input bg-gray-100 px-3 py-2 text-xs text-gray-600">
            This module is off. Turn it on to use it and choose its features.
          </p>
        )}
        {error && (
          <p role="alert" className="rounded-input bg-red-50 px-3 py-2 text-xs text-red-600">
            Choose at least one feature, or turn the module off.
          </p>
        )}
      </div>

      <div className={cn('flex flex-col gap-3', !isOn && 'opacity-60')}>
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-xs font-semibold text-(--module-btn-bg,var(--color-brand))">
            {module.exclusive ? 'Features (choose one)' : 'Features'}
          </h3>
          {options.length > 0 && !module.exclusive && (
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="xs"
                onClick={() => onSetAll(true)}
                disabled={locked}
              >
                Enable all
              </Button>
              <Button
                variant="secondary"
                size="xs"
                onClick={() => onSetAll(false)}
                disabled={locked}
              >
                Disable all
              </Button>
            </div>
          )}
        </div>

        {module.comingSoon ? (
          <p className={cardClass('p-4 text-sm text-gray-500')}>No features are available yet.</p>
        ) : options.length === 0 ? (
          <p className={cardClass('p-4 text-sm text-gray-500')}>
            {module.name} has no separate features. Turning the module on gives access to all of it.
          </p>
        ) : (
          <div
            role={module.exclusive ? 'radiogroup' : undefined}
            className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5"
          >
            {options.map((option) => {
              const on = isFeatureOn(option.key);
              const body = (
                <>
                  <div className="flex w-full items-center gap-2">
                    <AvatarIcon name={option.key} color={color} />
                    <p className="min-w-0 text-xs font-bold text-gray-900">{option.label}</p>
                  </div>
                  <p className="flex-1 text-[11px] leading-snug text-gray-500">
                    {option.description}
                  </p>
                </>
              );
              const cardLayout = 'flex flex-col items-start gap-2 p-3 text-left';
              const footer =
                'flex w-full items-center justify-between gap-2 border-t border-gray-100 pt-2';
              const state = (
                <span
                  className={cn('text-xs font-medium', on ? 'text-green-600' : 'text-gray-400')}
                >
                  {option.comingSoon
                    ? 'Coming soon'
                    : module.exclusive
                      ? on
                        ? 'Selected'
                        : 'Not selected'
                      : on
                        ? 'Enabled'
                        : 'Disabled'}
                </span>
              );

              // Picking one switches the others off.
              return module.exclusive ? (
                <button
                  key={option.key}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  disabled={locked || option.comingSoon}
                  onClick={() =>
                    onFeatures(
                      Object.fromEntries(options.map((o) => [o.key, o.key === option.key])),
                    )
                  }
                  style={{ '--tile-color': color } as React.CSSProperties}
                  className={cardClass(
                    cn(
                      cardLayout,
                      'enabled:cursor-pointer enabled:hover:border-(--tile-color) disabled:cursor-not-allowed',
                      on && 'border-(--tile-color) ring-1 ring-(--tile-color)',
                      option.comingSoon && 'opacity-60',
                    ),
                  )}
                >
                  {body}
                  <span className={footer}>
                    {state}
                    <span
                      className={cn(
                        'h-4 w-4 shrink-0 rounded-full border-2',
                        on ? 'border-[5px] border-green-500' : 'border-gray-300',
                      )}
                    />
                  </span>
                </button>
              ) : (
                <div key={option.key} className={cardClass(cardLayout)}>
                  {body}
                  <div className={footer}>
                    {state}
                    <Toggle
                      label={option.label}
                      enabled={on}
                      onChange={(v) => onFeatures({ [option.key]: v })}
                      disabled={locked}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <ModuleSettings tenant={tenant} moduleKey={module.key} />
    </section>
  );
}

/** Settings that save on their own. They follow what is saved, as the server requires. */
function ModuleSettings({ tenant, moduleKey }: { tenant: Tenant; moduleKey: string }) {
  if (moduleKey === 'hr' && tenant.moduleConfig?.hr && tenant.featureConfig?.hr?.projects) {
    return (
      <TenantProjectsLabel tenantId={tenant.id} savedName={tenant.labelConfig?.projects ?? ''} />
    );
  }
  if (moduleKey === 'marketing' && tenant.moduleConfig?.marketing) {
    return <SmsSettings tenantId={tenant.id} />;
  }
  return null;
}

function SmsSettings({ tenantId }: { tenantId: string }) {
  const [tab, setTab] = useState<'senders' | 'wallet'>('senders');
  const { data: requests = [] } = useTenantSmsCreditRequests(tenantId);
  const pending = requests.filter((r) => r.status === 'PENDING').length;

  return (
    <div className="flex flex-col gap-3">
      <div className="self-start">
        <SegmentedToggle
          value={tab}
          onChange={setTab}
          options={[
            { value: 'senders', label: 'SMS Sender IDs' },
            { value: 'wallet', label: pending ? `SMS Wallet (${pending})` : 'SMS Wallet' },
          ]}
        />
      </div>
      {tab === 'senders' ? (
        <TenantSmsSenderIds tenantId={tenantId} />
      ) : (
        <TenantSmsWallet tenantId={tenantId} />
      )}
    </div>
  );
}
