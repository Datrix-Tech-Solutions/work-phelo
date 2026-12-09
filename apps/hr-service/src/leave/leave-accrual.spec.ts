import {
  accruedDaysToDate,
  accruedMonths,
  availableAccruedDays,
} from './leave-accrual';

describe('accrued leave', () => {
  const hired = new Date('2020-01-01T00:00:00Z');
  const on = (iso: string) => new Date(`${iso}T12:00:00Z`);

  it('counts only completed months', () => {
    expect(
      accruedMonths({ year: 2026, hireDate: hired, today: on('2026-01-31') }),
    ).toBe(0);
    expect(
      accruedMonths({ year: 2026, hireDate: hired, today: on('2026-03-01') }),
    ).toBe(2);
    expect(
      accruedMonths({ year: 2026, hireDate: hired, today: on('2026-12-31') }),
    ).toBe(11);
  });

  it('rounds the earned days down to whole days', () => {
    // 21 / 12 = 1.75 a month: 2 months = 3.5 -> 3.
    expect(
      accruedDaysToDate({
        daysAllowed: 21,
        year: 2026,
        hireDate: hired,
        today: on('2026-03-10'),
      }),
    ).toBe(3);
    expect(
      accruedDaysToDate({
        daysAllowed: 24,
        year: 2026,
        hireDate: hired,
        today: on('2026-07-01'),
      }),
    ).toBe(12);
  });

  it('starts a mid-year hire at their hire month', () => {
    const hire = new Date('2026-04-15T00:00:00Z');
    expect(
      accruedMonths({ year: 2026, hireDate: hire, today: on('2026-04-30') }),
    ).toBe(0);
    expect(
      accruedMonths({ year: 2026, hireDate: hire, today: on('2026-07-01') }),
    ).toBe(3);
  });

  it('treats ended years as fully earned and future years as nothing', () => {
    expect(
      accruedMonths({ year: 2025, hireDate: hired, today: on('2026-03-01') }),
    ).toBe(12);
    expect(
      accruedMonths({
        year: 2025,
        hireDate: new Date('2025-10-01T00:00:00Z'),
        today: on('2026-03-01'),
      }),
    ).toBe(3);
    expect(
      accruedMonths({ year: 2027, hireDate: hired, today: on('2026-03-01') }),
    ).toBe(0);
    expect(
      accruedMonths({
        year: 2026,
        hireDate: new Date('2027-02-01T00:00:00Z'),
        today: on('2026-03-01'),
      }),
    ).toBe(0);
  });

  it('takes used and pending days off what has been earned', () => {
    expect(availableAccruedDays({ usedDays: 1, pendingDays: 1 }, 3)).toBe(1);
    expect(availableAccruedDays({ usedDays: 5, pendingDays: 0 }, 3)).toBe(0);
  });
});
