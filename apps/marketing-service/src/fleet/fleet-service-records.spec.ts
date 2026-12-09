import {
  addInterval,
  addMonths,
  maintenanceSchedule,
  serviceTotals,
} from './fleet-service-records';

const d = (value: string) => new Date(`${value}T00:00:00.000Z`);
const NOW = d('2026-12-09');

describe('addMonths', () => {
  it('clamps to the end of a shorter month', () => {
    expect(addMonths(d('2026-01-31'), 1).toISOString().slice(0, 10)).toBe(
      '2026-02-28',
    );
    expect(addMonths(d('2028-01-31'), 1).toISOString().slice(0, 10)).toBe(
      '2028-02-29',
    );
  });

  it('rolls over the year', () => {
    expect(addMonths(d('2026-11-15'), 3).toISOString().slice(0, 10)).toBe(
      '2027-02-15',
    );
  });
});

describe('addInterval', () => {
  const iso = (date: Date) => date.toISOString().slice(0, 10);

  it('adds days, weeks and months', () => {
    expect(iso(addInterval(d('2026-12-09'), 10, 'DAYS'))).toBe('2026-12-19');
    expect(iso(addInterval(d('2026-12-09'), 2, 'WEEKS'))).toBe('2026-12-23');
    expect(iso(addInterval(d('2026-12-09'), 2, 'MONTHS'))).toBe('2027-02-09');
  });
});

describe('maintenanceSchedule', () => {
  it('works in days and weeks as well as months', () => {
    expect(maintenanceSchedule(30, 'DAYS', d('2026-11-20'), NOW)).toMatchObject(
      {
        nextDueDate: '2026-12-20',
        state: 'DUE_SOON',
      },
    );
    expect(maintenanceSchedule(2, 'WEEKS', d('2026-11-20'), NOW)).toMatchObject(
      {
        nextDueDate: '2026-12-04',
        daysLeft: -5,
        state: 'OVERDUE',
      },
    );
  });

  it('is not judged when the unit is missing', () => {
    expect(maintenanceSchedule(6, null, d('2026-01-01'), NOW).state).toBeNull();
  });

  it('has nothing to judge without an interval or a service', () => {
    expect(
      maintenanceSchedule(null, 'MONTHS', d('2026-01-01'), NOW).state,
    ).toBeNull();
    expect(maintenanceSchedule(6, 'MONTHS', null, NOW).state).toBeNull();
  });

  it('is OK well before the due date', () => {
    const s = maintenanceSchedule(6, 'MONTHS', d('2026-12-01'), NOW);
    expect(s).toMatchObject({ nextDueDate: '2027-06-01', state: 'OK' });
  });

  it('is DUE_SOON inside the warning window and on the due day itself', () => {
    expect(
      maintenanceSchedule(3, 'MONTHS', d('2026-09-20'), NOW),
    ).toMatchObject({
      nextDueDate: '2026-12-20',
      daysLeft: 11,
      state: 'DUE_SOON',
    });
    expect(
      maintenanceSchedule(3, 'MONTHS', d('2026-09-09'), NOW),
    ).toMatchObject({
      daysLeft: 0,
      state: 'DUE_SOON',
    });
  });

  it('is OVERDUE from the day after', () => {
    expect(
      maintenanceSchedule(3, 'MONTHS', d('2026-09-08'), NOW),
    ).toMatchObject({
      daysLeft: -1,
      state: 'OVERDUE',
    });
  });
});

describe('serviceTotals', () => {
  it('splits counts and costs by kind and rounds to cents', () => {
    expect(
      serviceTotals([
        { kind: 'REPAIR', count: 3, cost: 100.1 + 200.2 },
        { kind: 'MAINTENANCE', count: 2, cost: 80 },
      ]),
    ).toEqual({
      maintenanceCount: 2,
      maintenanceCost: 80,
      repairCount: 3,
      repairCost: 300.3,
      totalCost: 380.3,
    });
  });

  it('is all zeros with no records', () => {
    expect(serviceTotals([])).toEqual({
      maintenanceCount: 0,
      maintenanceCost: 0,
      repairCount: 0,
      repairCost: 0,
      totalCost: 0,
    });
  });
});
