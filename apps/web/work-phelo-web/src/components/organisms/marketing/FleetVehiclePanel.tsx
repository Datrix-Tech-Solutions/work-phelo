'use client';

import { useMemo, useState } from 'react';
import { SidePanel } from '@/components/organisms/shared/SidePanel';
import { Button } from '@/components/atoms/Button';
import { SearchSelect } from '@/components/atoms/SearchSelect';
import { DatePicker } from '@/components/atoms/DatePicker';
import {
  useCreateFleetVehicle,
  useFleetOptions,
  useUpdateFleetVehicle,
} from '@/hooks/marketing/useFleet';
import { useToast } from '@/hooks/useToast';
import { apiErrorMessage } from '@/lib/apiError';
import {
  FUEL_TYPE_OPTIONS,
  INTERVAL_UNIT_OPTIONS,
  MAX_INTERVAL,
  VEHICLE_TYPE_OPTIONS,
} from '@/lib/fleetOptions';
import { inputClass } from '@/lib/utils';
import type { FleetIntervalUnit, FleetVehicle } from '@/types/marketing';

interface FormValues {
  registrationNumber: string;
  vehicleType: string;
  make: string;
  model: string;
  yearOfRegistration: string;
  fuelType: string;
  currentMileage: string;
  insuranceStartDate: string;
  insuranceExpiryDate: string;
  safetyCertificateIssuedOn: string;
  safetyCertificateExpiresOn: string;
  maintenanceIntervalValue: string;
  maintenanceIntervalUnit: FleetIntervalUnit;
  branchId: string;
  assignedDriverId: string;
  status: string;
}

type FormErrors = Partial<
  Record<
    | 'registrationNumber'
    | 'vehicleType'
    | 'make'
    | 'model'
    | 'yearOfRegistration'
    | 'fuelType'
    | 'currentMileage'
    | 'insuranceStartDate'
    | 'insuranceExpiryDate'
    | 'safetyCertificateIssuedOn'
    | 'safetyCertificateExpiresOn'
    | 'maintenanceIntervalValue',
    string
  >
>;

const EMPTY: FormValues = {
  registrationNumber: '',
  vehicleType: '',
  make: '',
  model: '',
  yearOfRegistration: '',
  fuelType: '',
  currentMileage: '',
  insuranceStartDate: '',
  insuranceExpiryDate: '',
  safetyCertificateIssuedOn: '',
  safetyCertificateExpiresOn: '',
  maintenanceIntervalValue: '',
  maintenanceIntervalUnit: 'MONTHS',
  branchId: '',
  assignedDriverId: '',
  status: 'AVAILABLE',
};

const MIN_YEAR = 1950;
const REGISTRATION_MAX_LENGTH = 20;
const INITIAL_STATUS_OPTIONS = [
  { value: 'AVAILABLE', label: 'Available' },
  { value: 'MAINTENANCE', label: 'Under Maintenance' },
];

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-xs font-semibold text-gray-400 uppercase tracking-widest -mb-1">
      {children}
    </p>
  );
}

function valuesFor(vehicle: FleetVehicle): FormValues {
  return {
    ...EMPTY,
    registrationNumber: vehicle.registrationNumber ?? '',
    vehicleType: vehicle.vehicleType ?? '',
    make: vehicle.make ?? '',
    model: vehicle.model ?? '',
    yearOfRegistration: vehicle.yearOfRegistration?.toString() ?? '',
    fuelType: vehicle.fuelType ?? '',
    currentMileage: vehicle.currentMileage?.toString() ?? '',
    insuranceStartDate: vehicle.insuranceStartDate ?? '',
    insuranceExpiryDate: vehicle.insuranceExpiryDate ?? '',
    safetyCertificateIssuedOn: vehicle.safetyCertificateIssuedOn ?? '',
    safetyCertificateExpiresOn: vehicle.safetyCertificateExpiresOn ?? '',
    maintenanceIntervalValue: vehicle.maintenance?.intervalValue?.toString() ?? '',
    maintenanceIntervalUnit: vehicle.maintenance?.intervalUnit ?? 'MONTHS',
    branchId: vehicle.branch?.id ?? '',
  };
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  /** When set the panel edits this vehicle; otherwise it creates a new one. */
  vehicle?: FleetVehicle | null;
}

export function FleetVehiclePanel({ isOpen, onClose, vehicle }: Props) {
  const toast = useToast();
  const createVehicle = useCreateFleetVehicle();
  const updateVehicle = useUpdateFleetVehicle();
  const { data: options } = useFleetOptions();
  const isEdit = !!vehicle;
  const isPending = createVehicle.isPending || updateVehicle.isPending;

  const [values, setValues] = useState<FormValues>(EMPTY);
  const [errors, setErrors] = useState<FormErrors>({});
  // Re-seed the form whenever the panel opens for a different vehicle (or for create).
  const seedKey = isOpen ? (vehicle?.assetId ?? 'new') : null;
  const [seededFor, setSeededFor] = useState<string | null>(null);
  if (seedKey !== seededFor) {
    setSeededFor(seedKey);
    setValues(vehicle ? valuesFor(vehicle) : EMPTY);
    setErrors({});
  }

  const branchOptions = useMemo(
    () => (options?.branches ?? []).map((b) => ({ value: b.id, label: b.name })),
    [options],
  );
  const driverOptions = useMemo(
    () => (options?.drivers ?? []).map((d) => ({ value: d.id, label: d.name })),
    [options],
  );

  function set<K extends keyof FormValues>(key: K, value: FormValues[K]) {
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  function handleClose() {
    onClose();
  }

  function validate(): boolean {
    const next: FormErrors = {};
    const year = Number(values.yearOfRegistration);
    const mileage = Number(values.currentMileage);
    if (values.registrationNumber.trim().length > REGISTRATION_MAX_LENGTH) {
      next.registrationNumber = `Keep it to ${REGISTRATION_MAX_LENGTH} characters or fewer.`;
    }
    if (!values.vehicleType) next.vehicleType = 'Vehicle type is required.';
    if (!values.make.trim()) next.make = 'Make is required.';
    if (!values.model.trim()) next.model = 'Model is required.';
    if (!Number.isInteger(year) || year < MIN_YEAR || year > new Date().getFullYear() + 1) {
      next.yearOfRegistration = 'Enter a valid year of registration.';
    }
    if (!values.fuelType) next.fuelType = 'Fuel type is required.';
    // Mileage is optional, but must be a valid reading when given.
    if (values.currentMileage.trim() !== '' && (!Number.isInteger(mileage) || mileage < 0)) {
      next.currentMileage = 'Enter a valid mileage in km, or leave it blank.';
    }
    const interval = Number(values.maintenanceIntervalValue);
    const maxInterval = MAX_INTERVAL[values.maintenanceIntervalUnit];
    if (
      values.maintenanceIntervalValue.trim() !== '' &&
      (!Number.isInteger(interval) || interval < 1 || interval > maxInterval)
    ) {
      next.maintenanceIntervalValue = `Enter a whole number from 1 to ${maxInterval}, or leave it blank.`;
    }
    // Insurance and the safety certificate are optional, but each needs both dates, in order.
    const pairs = [
      ['insuranceStartDate', 'insuranceExpiryDate', 'insurance'],
      ['safetyCertificateIssuedOn', 'safetyCertificateExpiresOn', 'certificate'],
    ] as const;
    for (const [startKey, endKey, noun] of pairs) {
      const start = values[startKey];
      const end = values[endKey];
      if (!start && !end) continue;
      if (!start) next[startKey] = `Enter when the ${noun} starts, or clear the expiry date.`;
      else if (!end) next[endKey] = `Enter when the ${noun} expires, or clear the start date.`;
      else if (end < start) next[endKey] = 'The expiry date can’t be before the start date.';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  function details() {
    const hasMileage = values.currentMileage.trim() !== '';
    const registrationNumber = values.registrationNumber.trim();
    return {
      // Editing: a blank field clears the stored number. Creating: just omit it.
      ...(registrationNumber ? { registrationNumber } : vehicle ? { registrationNumber: '' } : {}),
      vehicleType: values.vehicleType,
      make: values.make.trim(),
      model: values.model.trim(),
      yearOfRegistration: Number(values.yearOfRegistration),
      fuelType: values.fuelType,
      // Editing: a blank field clears the stored value. Creating: just omit it.
      ...(hasMileage
        ? { currentMileage: Number(values.currentMileage) }
        : vehicle
          ? { currentMileage: null }
          : {}),
      // Editing: a blank interval clears the schedule. Creating: just omit it.
      ...(values.maintenanceIntervalValue.trim() !== ''
        ? {
            maintenanceIntervalValue: Number(values.maintenanceIntervalValue),
            maintenanceIntervalUnit: values.maintenanceIntervalUnit,
          }
        : vehicle
          ? { maintenanceIntervalValue: null, maintenanceIntervalUnit: null }
          : {}),
      ...documentDates(),
    };
  }

  function documentDates() {
    const keys = [
      'insuranceStartDate',
      'insuranceExpiryDate',
      'safetyCertificateIssuedOn',
      'safetyCertificateExpiresOn',
    ] as const;
    // Editing: a blank date clears the stored one. Creating: just omit it.
    const dates: Partial<Record<(typeof keys)[number], string | null>> = {};
    for (const key of keys) {
      if (values[key]) dates[key] = values[key];
      else if (vehicle) dates[key] = null;
    }
    return dates;
  }

  function handleSubmit() {
    if (!validate()) return;

    if (vehicle) {
      updateVehicle.mutate(
        {
          assetId: vehicle.assetId,
          ...details(),
          branchId: values.branchId || null,
        },
        {
          onSuccess: () => {
            toast.success('Vehicle updated');
            handleClose();
          },
          onError: (error) => toast.error(apiErrorMessage(error, 'Failed to update vehicle')),
        },
      );
      return;
    }

    createVehicle.mutate(
      {
        ...details(),
        ...(values.branchId ? { branchId: values.branchId } : {}),
        ...(values.assignedDriverId ? { assignedDriverId: values.assignedDriverId } : {}),
        status: values.status === 'MAINTENANCE' ? 'MAINTENANCE' : 'AVAILABLE',
      },
      {
        onSuccess: (created) => {
          if (created.warnings.length) {
            toast.error(created.warnings.join(' '));
          } else {
            toast.success('Vehicle added');
          }
          handleClose();
        },
        onError: (error) => toast.error(apiErrorMessage(error, 'Failed to add vehicle')),
      },
    );
  }

  const textField = (
    key: 'registrationNumber' | 'make' | 'model',
    label: string,
    placeholder: string,
  ) => (
    <div className="flex flex-col gap-(--field-label-gap,0.125rem)">
      <label className="text-sm font-bold text-gray-900">{label}</label>
      <input
        type="text"
        placeholder={placeholder}
        value={values[key]}
        onChange={(e) => set(key, e.target.value)}
        className={inputClass(errors[key])}
      />
      {errors[key] && <p className="text-xs text-red-500">{errors[key]}</p>}
    </div>
  );

  const numberField = (
    key: 'yearOfRegistration' | 'currentMileage' | 'maintenanceIntervalValue',
    label: string,
    placeholder: string,
  ) => (
    <div className="flex flex-col gap-(--field-label-gap,0.125rem)">
      <label className="text-sm font-bold text-gray-900">{label}</label>
      <input
        type="number"
        inputMode="numeric"
        min={0}
        placeholder={placeholder}
        value={values[key] ?? ''}
        onChange={(e) => set(key, e.target.value)}
        className={inputClass(errors[key])}
      />
      {errors[key] && <p className="text-xs text-red-500">{errors[key]}</p>}
    </div>
  );

  return (
    <SidePanel
      isOpen={isOpen}
      onClose={handleClose}
      title={
        isEdit ? (vehicle?.needsFleetDetails ? 'Add Fleet Details' : 'Edit Vehicle') : 'Add Vehicle'
      }
      description={
        isEdit
          ? 'Update this vehicle’s fleet details.'
          : 'Register a new vehicle. It will also appear in HR assets.'
      }
      footer={
        <div className="flex justify-end gap-3">
          <Button variant="outline" onClick={handleClose} disabled={isPending}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} isLoading={isPending} loadingText="Saving…">
            {isEdit ? 'Save Changes' : 'Add Vehicle'}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-(--field-stack-gap,0.75rem)">
        <SectionTitle>Vehicle Details</SectionTitle>

        <div className="grid grid-cols-3 gap-4">
          {textField('registrationNumber', 'Registration Number — optional', 'eg; GR 1234-24')}
          {textField('make', 'Make', 'eg; Toyota')}
          {textField('model', 'Model', 'eg; Hilux')}
        </div>

        <div className="grid grid-cols-3 gap-4">
          <SearchSelect
            label="Vehicle Type"
            placeholder="Select vehicle type"
            options={VEHICLE_TYPE_OPTIONS}
            value={values.vehicleType}
            onChange={(v) => set('vehicleType', v)}
            error={errors.vehicleType}
          />
          {numberField('yearOfRegistration', 'Year of Registration', 'eg; 2022')}
          <SearchSelect
            label="Fuel Type"
            placeholder="Select fuel type"
            options={FUEL_TYPE_OPTIONS}
            value={values.fuelType}
            onChange={(v) => set('fuelType', v)}
            error={errors.fuelType}
          />
        </div>

        <SectionTitle>Servicing — optional</SectionTitle>

        <div className="grid grid-cols-3 gap-4">
          {numberField('currentMileage', 'Current Mileage (km) — optional', 'eg; 45000')}
          <SearchSelect
            label="Unit"
            options={INTERVAL_UNIT_OPTIONS}
            value={values.maintenanceIntervalUnit}
            onChange={(v) => set('maintenanceIntervalUnit', v as FleetIntervalUnit)}
          />
          {numberField('maintenanceIntervalValue', 'Service every', 'eg; 6')}
        </div>
        <p className="text-xs text-gray-500 -mt-1">
          The vehicle is flagged as due for maintenance when this long has passed since its last
          maintenance service. It can still be requested while due.
        </p>

        <SectionTitle>Insurance — optional</SectionTitle>

        <div className="grid grid-cols-2 gap-4">
          <DatePicker
            label="Date Insured"
            value={values.insuranceStartDate}
            onChange={(v) => set('insuranceStartDate', v)}
            error={errors.insuranceStartDate}
          />
          <DatePicker
            label="Expiration Date"
            value={values.insuranceExpiryDate}
            onChange={(v) => set('insuranceExpiryDate', v)}
            minDate={values.insuranceStartDate || undefined}
            error={errors.insuranceExpiryDate}
          />
        </div>

        <SectionTitle>Vehicle Safety Certificate — optional</SectionTitle>

        <div className="grid grid-cols-2 gap-4">
          <DatePicker
            label="Issued On"
            value={values.safetyCertificateIssuedOn}
            onChange={(v) => set('safetyCertificateIssuedOn', v)}
            error={errors.safetyCertificateIssuedOn}
          />
          <DatePicker
            label="Expires On"
            value={values.safetyCertificateExpiresOn}
            onChange={(v) => set('safetyCertificateExpiresOn', v)}
            minDate={values.safetyCertificateIssuedOn || undefined}
            error={errors.safetyCertificateExpiresOn}
          />
        </div>

        <p className="text-xs text-gray-500 -mt-1">
          A vehicle is unavailable for use once its insurance or safety certificate has expired. You
          get a warning 30 days before.
        </p>

        <SectionTitle>Assignment</SectionTitle>

        <div className="grid grid-cols-2 gap-4">
          <SearchSelect
            label="Branch"
            placeholder="Select branch"
            options={branchOptions}
            value={values.branchId}
            onChange={(v) => set('branchId', v)}
          />
          {!isEdit && (
            <SearchSelect
              label="Assigned Driver"
              placeholder="Select driver"
              options={driverOptions}
              value={values.assignedDriverId}
              onChange={(v) => set('assignedDriverId', v)}
              disabled={values.status === 'MAINTENANCE'}
            />
          )}
        </div>

        {!isEdit && (
          <>
            {options && driverOptions.length === 0 && (
              <p className="text-xs text-amber-600 -mt-1">
                No transport officers yet. Add drivers under Transport Officers first.
              </p>
            )}
            <SearchSelect
              label="Status"
              placeholder="Select status"
              options={INITIAL_STATUS_OPTIONS}
              value={values.status}
              onChange={(v) => {
                set('status', v);
                if (v === 'MAINTENANCE') set('assignedDriverId', '');
              }}
            />
          </>
        )}
      </div>
    </SidePanel>
  );
}
