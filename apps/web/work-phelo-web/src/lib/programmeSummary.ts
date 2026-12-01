import type { Programme, TimeTotal } from '@/types/timesheet';

export interface ProgrammeMember {
  id: string;
  name: string;
  role: string;
  minutes: number;
  /** Per hour: their own rate if they have one, otherwise the project's. */
  rate: number;
  /** Set only when the member has a rate of their own. */
  ownRate?: number;
  /** Their time at that rate. */
  cost: number;
}

type Worked = Pick<TimeTotal, 'employeeId' | 'minutes'>;

const sumMinutes = (time: Worked[]) => time.reduce((sum, t) => sum + t.minutes, 0);

/** The figures a programme's details are made of. `time` is the programme's own. */
export function summariseProgramme(
  programme: Programme,
  time: Worked[],
  nameOf: (employeeId: string) => string,
) {
  const { managerId, memberIds, budget, estimatedHours } = programme;
  const minutes = sumMinutes(time);
  const rate = estimatedHours > 0 ? budget / estimatedHours : 0;

  // The manager and members, and anyone else who has time on the project.
  const peopleIds = [
    ...new Set([managerId, ...memberIds, ...time.map((t) => t.employeeId)].filter(Boolean)),
  ];
  const members: ProgrammeMember[] = peopleIds.map((id) => {
    const worked = sumMinutes(time.filter((t) => t.employeeId === id));
    const role =
      id === managerId ? 'Project Manager' : memberIds.includes(id) ? 'Member' : 'Not on the team';
    const ownRate = programme.memberRates?.[id];
    const memberRate = ownRate ?? rate;
    return {
      id,
      name: nameOf(id),
      role,
      minutes: worked,
      rate: memberRate,
      ownRate,
      cost: (worked / 60) * memberRate,
    };
  });

  return {
    minutes,
    rate,
    cost: members.reduce((sum, m) => sum + m.cost, 0),
    timeUsed: estimatedHours > 0 ? Math.round((minutes / 60 / estimatedHours) * 100) : 0,
    members,
  };
}

export type ProgrammeSummary = ReturnType<typeof summariseProgramme>;
