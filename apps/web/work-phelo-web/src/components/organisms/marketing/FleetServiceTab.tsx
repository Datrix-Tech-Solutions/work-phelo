'use client';

import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/atoms/Button';
import { DatePicker } from '@/components/atoms/DatePicker';
import { SearchSelect } from '@/components/atoms/SearchSelect';
import { TableButton } from '@/components/atoms/TableButton';
import {
  useCreateFleetServiceRecord,
  useDeleteFleetServiceRecord,
  useFleetServiceRecords,
} from '@/hooks/marketing/useFleet';
import { useToast } from '@/hooks/useToast';
import { apiErrorMessage } from '@/lib/apiError';
import {
  MAINTENANCE_STATE_STYLES,
  SERVICE_KIND_OPTIONS,
  describeInterval,
} from '@/lib/fleetOptions';
import { formatTravelDate } from '@/lib/requestOptions';
import { formatMoney } from '@/lib/timesheetTime';
import { cn, inputClass } from '@/lib/utils';
import type { FleetServiceKind, FleetVehicle } from '@/types/marketing';

interface FormValues {
  kind: FleetServiceKind;
  serviceDate: string;
  cost: string;
  vendor: string;
  description: string;
  odometer: string;
}

type FormErrors = Partial<Record<'serviceDate' | 'cost' | 'odometer', string>>;

const EMPTY: FormValues = {
  kind: 'MAINTENANCE',
  serviceDate: '',
  cost: '',
  vendor: '',
  description: '',
  odometer: '',
};

const KIND_LABELS: Record<FleetServiceKind, { label: string; bg: string; text: string }> = {
  MAINTENANCE: { label: 'Maintenance', bg: 'bg-yellow-50', text: 'text-yellow-700' },
  REPAIR: { label: 'Repair', bg: 'bg-red-50', text: 'text-red-700' },
};

/** A titled section that can be folded away. Its content stays mounted, so a half-filled form survives. */
function CollapsibleSection({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <section className="flex flex-col gap-3">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="mt-1 flex w-full items-center justify-between gap-2 text-left"
      >
        <span className="text-xs font-semibold text-gray-400 uppercase tracking-widest">
          {title}
        </span>
        <ChevronDown
          className={cn(
            'h-4 w-4 shrink-0 text-gray-400 transition-transform',
            !open && '-rotate-90',
          )}
        />
      </button>
      <div hidden={!open} className="flex flex-col gap-3">
        {children}
      </div>
    </section>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-xl border border-gray-200 p-3">
      <span className="text-xs text-gray-500">{label}</span>
      <span className="text-base font-bold text-gray-900">{value}</span>
      {hint && <span className="text-xs text-gray-400">{hint}</span>}
    </div>
  );
}

interface Props {
  vehicle: FleetVehicle;
  /** Without edit permission the history is read-only. */
  canEdit: boolean;
}

/**
 * A vehicle's maintenance and repair history: what was done, when, and what it cost. Mount it
 * with `key={vehicle.assetId}` so the form starts blank for each vehicle.
 */
export function FleetServiceTab({ vehicle, canEdit }: Props) {
  const toast = useToast();
  const { assetId } = vehicle;
  const records = useFleetServiceRecords(assetId);
  const createRecord = useCreateFleetServiceRecord(assetId);
  const deleteRecord = useDeleteFleetServiceRecord(assetId);

  const [values, setValues] = useState<FormValues>(EMPTY);
  const [errors, setErrors] = useState<FormErrors>({});
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const summary = records.data?.pages[0]?.summary;
  const items = records.data?.pages.flatMap((page) => page.data) ?? [];
  const total = records.data?.pages[0]?.meta.total ?? 0;
  const schedule = summary?.schedule;
  const scheduleStyle = schedule?.state ? MAINTENANCE_STATE_STYLES[schedule.state] : null;

  function set<K extends keyof FormValues>(key: K, value: FormValues[K]) {
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  function validate() {
    const next: FormErrors = {};
    const cost = Number(values.cost);
    const odometer = Number(values.odometer);
    const today = new Date().toISOString().slice(0, 10);
    if (!values.serviceDate) next.serviceDate = 'Enter the date the work was done.';
    else if (values.serviceDate > today) next.serviceDate = 'The date can’t be in the future.';
    if (values.cost.trim() === '' || !Number.isFinite(cost) || cost < 0) {
      next.cost = 'Enter the cost (0 if there was none).';
    } else if (Math.round(cost * 100) !== cost * 100 && !/^\d+(\.\d{1,2})?$/.test(values.cost)) {
      next.cost = 'Use at most 2 decimal places.';
    }
    if (values.odometer.trim() !== '' && (!Number.isInteger(odometer) || odometer < 0)) {
      next.odometer = 'Enter a valid reading in km, or leave it blank.';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  function handleSubmit() {
    if (!validate()) return;
    createRecord.mutate(
      {
        kind: values.kind,
        serviceDate: values.serviceDate,
        cost: Number(values.cost),
        ...(values.vendor.trim() ? { vendor: values.vendor.trim() } : {}),
        ...(values.description.trim() ? { description: values.description.trim() } : {}),
        ...(values.odometer.trim() ? { odometer: Number(values.odometer) } : {}),
      },
      {
        onSuccess: () => {
          toast.success(values.kind === 'REPAIR' ? 'Repair recorded' : 'Maintenance recorded');
          setValues({ ...EMPTY, kind: values.kind });
          setErrors({});
        },
        onError: (error) => toast.error(apiErrorMessage(error, 'Failed to save the record')),
      },
    );
  }

  function handleDelete(recordId: string) {
    deleteRecord.mutate(recordId, {
      onSuccess: () => {
        toast.success('Record deleted');
        setConfirmingId(null);
      },
      onError: (error) => toast.error(apiErrorMessage(error, 'Failed to delete the record')),
    });
  }

  const textField = (
    key: 'cost' | 'vendor' | 'description' | 'odometer',
    label: string,
    placeholder: string,
    inputMode?: 'decimal' | 'numeric',
  ) => (
    <div className="flex flex-col gap-(--field-label-gap,0.125rem)">
      <label className="text-sm font-bold text-gray-900">{label}</label>
      <input
        type="text"
        inputMode={inputMode}
        placeholder={placeholder}
        value={values[key]}
        onChange={(e) => set(key, e.target.value)}
        className={inputClass(key === 'cost' || key === 'odometer' ? errors[key] : undefined)}
      />
      {(key === 'cost' || key === 'odometer') && errors[key] && (
        <p className="text-xs text-red-500">{errors[key]}</p>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-3">
      <CollapsibleSection title="Summary">
        {!summary && records.isLoading ? (
          <p className="text-sm text-gray-400 text-center py-4">Loading…</p>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <Stat
              label="Repairs"
              value={String(summary?.repairCount ?? 0)}
              hint={formatMoney(summary?.repairCost ?? 0)}
            />
            <Stat
              label="Maintenance services"
              value={String(summary?.maintenanceCount ?? 0)}
              hint={formatMoney(summary?.maintenanceCost ?? 0)}
            />
            <Stat label="Total spent" value={formatMoney(summary?.totalCost ?? 0)} />
            <div className="flex flex-col gap-0.5 rounded-xl border border-gray-200 p-3">
              <span className="text-xs text-gray-500">Next service</span>
              <span className="text-base font-bold text-gray-900">
                {schedule?.nextDueDate ? formatTravelDate(schedule.nextDueDate) : '—'}
              </span>
              <span className={cn('text-xs', scheduleStyle?.text ?? 'text-gray-400')}>
                {scheduleStyle
                  ? `${scheduleStyle.label}${
                      schedule?.daysLeft != null && schedule.state !== 'OK'
                        ? schedule.daysLeft < 0
                          ? ` · ${Math.abs(schedule.daysLeft)} days ago`
                          : schedule.daysLeft === 0
                            ? ' · today'
                            : ` · in ${schedule.daysLeft} days`
                        : ''
                    }`
                  : schedule?.intervalValue && schedule.intervalUnit
                    ? `Every ${describeInterval(schedule.intervalValue, schedule.intervalUnit)}. Record a maintenance service to start the schedule`
                    : 'No service interval set. Add one by editing the vehicle.'}
              </span>
            </div>
          </div>
        )}
      </CollapsibleSection>

      {canEdit && (
        <CollapsibleSection title="Record work done">
          <div className="grid grid-cols-2 gap-4">
            <SearchSelect
              label="Type"
              options={SERVICE_KIND_OPTIONS}
              value={values.kind}
              onChange={(v) => set('kind', v as FleetServiceKind)}
            />
            <DatePicker
              label="Date"
              value={values.serviceDate}
              onChange={(v) => set('serviceDate', v)}
              disableFuture
              error={errors.serviceDate}
            />
            {textField('cost', 'Cost', 'eg; 350.00', 'decimal')}
            {textField('odometer', 'Odometer (km) — optional', 'eg; 46000', 'numeric')}
          </div>
          {textField('vendor', 'Garage / vendor — optional', 'eg; Kwik Fit Garage')}
          {textField('description', 'What was done — optional', 'eg; Oil and filter change')}
          <Button onClick={handleSubmit} isLoading={createRecord.isPending} loadingText="Saving…">
            {values.kind === 'REPAIR' ? 'Record repair' : 'Record maintenance'}
          </Button>
          <p className="text-xs text-gray-500 -mt-1">
            Recording work doesn’t change the vehicle’s status. A maintenance service restarts the
            service interval; a repair doesn’t.
          </p>
        </CollapsibleSection>
      )}

      <CollapsibleSection title={`History${total > 0 ? ` (${total})` : ''}`}>
        {!records.isLoading && items.length === 0 && (
          <p className="text-sm text-gray-400 text-center py-4">Nothing recorded yet.</p>
        )}
        {records.isError && (
          <p className="text-sm text-red-500 text-center py-4">History could not be loaded.</p>
        )}
        {items.map((record) => {
          const kind = KIND_LABELS[record.kind];
          return (
            <div
              key={record.id}
              className="flex flex-col gap-1 rounded-xl border border-gray-200 p-3"
            >
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-semibold text-gray-900 truncate">
                  {record.description || kind.label}
                </span>
                <span
                  className={cn(
                    'px-2.5 py-0.5 rounded-full text-xs font-semibold shrink-0',
                    kind.bg,
                    kind.text,
                  )}
                >
                  {kind.label}
                </span>
              </div>
              <span className="text-xs text-gray-700">
                {formatTravelDate(record.serviceDate)} · {formatMoney(record.cost)}
                {record.odometer != null && ` · ${record.odometer.toLocaleString('en-GB')} km`}
              </span>
              {record.vendor && <span className="text-xs text-gray-500">{record.vendor}</span>}
              {canEdit && (
                <div className="flex items-center gap-2 pt-1">
                  {confirmingId === record.id ? (
                    <>
                      <span className="text-xs text-gray-500">Delete this record?</span>
                      <TableButton
                        variant="gray"
                        onClick={() => setConfirmingId(null)}
                        disabled={deleteRecord.isPending}
                      >
                        Cancel
                      </TableButton>
                      <TableButton
                        variant="red"
                        onClick={() => handleDelete(record.id)}
                        isLoading={deleteRecord.isPending}
                      >
                        Delete
                      </TableButton>
                    </>
                  ) : (
                    <TableButton variant="red" onClick={() => setConfirmingId(record.id)}>
                      Delete
                    </TableButton>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {records.hasNextPage && (
          <Button
            variant="outline"
            onClick={() => records.fetchNextPage()}
            isLoading={records.isFetchingNextPage}
            loadingText="Loading…"
          >
            Load more
          </Button>
        )}
      </CollapsibleSection>
    </div>
  );
}
