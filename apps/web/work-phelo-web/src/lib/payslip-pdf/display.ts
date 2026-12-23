// GENERATED from packages/payslip-pdf/src/display.ts by scripts/sync-payslip-pdf.mjs.
// Do not edit this copy. Change the package, then run: npm run sync:payslip-pdf

export type PayrollCountry = 'GH' | 'NG' | 'KE';

const COUNTRY_ALIASES: Record<string, PayrollCountry> = {
  gh: 'GH',
  gha: 'GH',
  ghana: 'GH',
  ng: 'NG',
  nga: 'NG',
  nigeria: 'NG',
  ke: 'KE',
  ken: 'KE',
  kenya: 'KE',
};

const DEFAULT_CURRENCY: Record<PayrollCountry, string> = {
  GH: 'GHS',
  NG: 'NGN',
  KE: 'KES',
};

const STATUTORY_LABELS: Record<
  PayrollCountry,
  { tabLabel: string; idLabel: string; employeeLabel: string }
> = {
  GH: { tabLabel: 'SSNIT', idLabel: 'SSNIT Number', employeeLabel: 'Employee SSNIT' },
  NG: { tabLabel: 'Pension', idLabel: 'Pension ID', employeeLabel: 'Employee Pension' },
  KE: { tabLabel: 'NSSF', idLabel: 'NSSF Number', employeeLabel: 'Employee NSSF' },
};

export function normalizePayrollCountry(value?: string | null): PayrollCountry {
  return COUNTRY_ALIASES[value?.trim().toLowerCase() ?? ''] ?? 'GH';
}

export function resolvePayrollCurrency(currency?: string | null, country?: string | null): string {
  return currency?.trim().toUpperCase() || DEFAULT_CURRENCY[normalizePayrollCountry(country)];
}

export function getPayrollLabels(country?: string | null) {
  return STATUTORY_LABELS[normalizePayrollCountry(country)];
}

/** Fixed locale so a payslip reads the same whether the browser or the server draws it. */
export const NUMBER_LOCALE = 'en-US';

export function formatMoney(
  value: string | number | null | undefined,
  currency?: string | null,
  country?: string | null,
): string {
  if (value == null) return '—';
  const amount = typeof value === 'string' ? parseFloat(value) : value;
  if (Number.isNaN(amount)) return '—';
  return `${resolvePayrollCurrency(currency, country)} ${amount.toLocaleString(NUMBER_LOCALE, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}
