export interface CostLine {
  currency: string;
  amount: number;
}

/**
 * A person's cost of the time they spent: their salary spread over the approved time they worked in
 * that month, so an hour costs the same whichever project it went to.
 */
export const costOfTime = (
  salary: number,
  minutes: number,
  monthMinutes: number,
) => (monthMinutes > 0 ? (salary * minutes) / monthMinutes : 0);

/**
 * Adds up costs by currency. Amounts in different currencies are never added together; cost without a
 * currency, because the person has no payroll group, is left out and flagged.
 */
export class CostTally {
  private readonly byCurrency = new Map<string, number>();
  incomplete = false;

  add(currency: string | null, amount: number) {
    if (!currency) {
      this.incomplete = true;
      return;
    }
    this.byCurrency.set(
      currency,
      (this.byCurrency.get(currency) ?? 0) + amount,
    );
  }

  lines(): CostLine[] {
    return [...this.byCurrency.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([currency, amount]) => ({
        currency,
        amount: Math.round(amount * 100) / 100,
      }));
  }
}
