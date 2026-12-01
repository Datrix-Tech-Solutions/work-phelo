import { useState } from 'react';
import { Clock, ListChecks, Search, Trash2, User } from 'lucide-react';
import { Avatar } from '@/components/atoms/Avatar';
import { AvatarStack } from '@/components/atoms/AvatarStack';
import { TableButton } from '@/components/atoms/TableButton';
import { AddActivityRow } from '@/components/molecules/hr/timesheet/AddActivityRow';
import {
  ActivityCell,
  ActivityList,
  ActivityRow,
} from '@/components/molecules/hr/timesheet/ActivityList';
import { useSaveAction } from '@/hooks/hr/useSaveAction';
import { useTimeEntries } from '@/hooks/hr/useTimeEntries';
import { useTimeSheetRecords } from '@/hooks/hr/useTimeSheetRecords';
import { formatDate } from '@/lib/formatters';
import { isActivityDone, programmeActivities } from '@/lib/programmeActivities';
import { formatWorked, totalMinutes, workedMinutes } from '@/lib/timesheetTime';
import { inputClass } from '@/lib/utils';
import { Programme, TimeEntry } from '@/types/timesheet';

interface ActivityGroup {
  id: string;
  activity: string;
  entries: TimeEntry[];
  minutes: number;
}

const NO_ACTIVITY = 'No activity given';

/** Every activity with the entries logged against it, most time first. Names differing only in case are one. */
function groupByActivity(names: string[], entries: TimeEntry[]): ActivityGroup[] {
  const groups = new Map<string, ActivityGroup>();
  for (const name of names) {
    groups.set(name.toLowerCase(), {
      id: name.toLowerCase(),
      activity: name,
      entries: [],
      minutes: 0,
    });
  }
  for (const entry of entries) {
    const key = entry.activity.toLowerCase();
    const group = groups.get(key) ?? {
      id: key || 'none',
      activity: entry.activity || NO_ACTIVITY,
      entries: [],
      minutes: 0,
    };
    group.entries.push(entry);
    groups.set(key, group);
  }
  return [...groups.values()]
    .map((g) => ({ ...g, minutes: totalMinutes(g.entries) }))
    .sort((a, b) => b.minutes - a.minutes);
}

interface Props {
  programme: Programme;
  nameOf: (employeeId: string) => string;
}

export function ProgrammeActivitiesTab({ programme, nameOf }: Props) {
  const { entries: logged } = useTimeEntries({ programmeId: programme.id });
  // Newest first.
  const entries = [...logged].sort((a, b) =>
    `${b.date}${b.startTime}`.localeCompare(`${a.date}${a.startTime}`),
  );
  const { addActivities, removeActivity, setActivityDone } = useTimeSheetRecords();
  const { save, saving } = useSaveAction();
  const canEdit = !!programme.access?.edit;
  const [search, setSearch] = useState('');
  const activityNames = programmeActivities(programme, entries);

  const query = search.trim().toLowerCase();
  const matching = entries.filter((e) =>
    [e.activity, nameOf(e.employeeId)].some((value) => value.toLowerCase().includes(query)),
  );
  // With a search, only the activities that have something matching; otherwise all of them.
  const activities = groupByActivity(query ? [] : activityNames, matching);

  return (
    <>
      <div className="relative w-full sm:w-72 shrink-0">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search activities or members…"
          className={inputClass(undefined, 'pl-9')}
        />
      </div>

      <ActivityList
        title="Activities"
        count={activities.length}
        noun={['activity', 'activities']}
        emptyMessage={query ? 'No activities found.' : 'No activities yet.'}
        footer={
          programme.access?.addActivities ? (
            <AddActivityRow
              existing={activityNames}
              onAdd={(name) =>
                save(() => addActivities(programme.id, [name]), 'Failed to add the activity')
              }
            />
          ) : undefined
        }
      >
        {activities.map((group) => {
          const people = [...new Set(group.entries.map((e) => e.employeeId))].map((id) => ({
            id,
            name: nameOf(id),
          }));
          const done = isActivityDone(programme, group.activity);
          // Entries saved without an activity aren't one that can be completed.
          const named = group.activity !== NO_ACTIVITY;
          return (
            <ActivityRow
              key={group.id}
              done={done}
              detail={done ? 'Completed' : undefined}
              icon={<ListChecks className="w-4 h-4" />}
              name={group.activity}
              gridClassName="grid-cols-[minmax(0,1fr)_120px_100px_120px_9rem]"
            >
              {/* Always something in this column, or the ones after it move across. */}
              {people.length > 0 ? (
                <AvatarStack people={people} size={32} />
              ) : (
                <span
                  className="flex w-8 h-8 items-center justify-center rounded-full bg-gray-100 text-gray-400"
                  aria-label="No one has logged time yet"
                  role="img"
                >
                  <User className="w-4 h-4" />
                </span>
              )}
              <ActivityCell label="Entries" value={String(group.entries.length)} />
              <ActivityCell label="Time Spent" value={formatWorked(group.minutes)} />
              {/* Each button keeps its own slot, so they line up down the list. */}
              <div className="grid grid-cols-[6rem_2.5rem] items-center justify-items-center gap-2">
                {named && canEdit ? (
                  <TableButton
                    variant={done ? 'gray' : 'green'}
                    className="w-24"
                    disabled={saving}
                    onClick={() =>
                      save(
                        () => setActivityDone(programme.id, group.activity, !done),
                        'Failed to update the activity',
                      )
                    }
                  >
                    {done ? 'Reopen' : 'Complete'}
                  </TableButton>
                ) : (
                  <span />
                )}
                {/* Only an activity nothing was logged against can go. */}
                {group.entries.length === 0 && canEdit ? (
                  <TableButton
                    variant="red"
                    aria-label={`Delete ${group.activity}`}
                    title="Delete activity"
                    disabled={saving}
                    onClick={() =>
                      save(
                        () => removeActivity(programme.id, group.activity),
                        'Failed to delete the activity',
                      )
                    }
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </TableButton>
                ) : (
                  <span />
                )}
              </div>
            </ActivityRow>
          );
        })}
      </ActivityList>

      <ActivityList
        title="Time Entries"
        count={matching.length}
        noun={['entry', 'entries']}
        emptyMessage={query ? 'No entries found.' : 'No time logged yet.'}
      >
        {matching.map((entry) => (
          <ActivityRow
            key={entry.id}
            icon={<Clock className="w-4 h-4" />}
            name={entry.activity || NO_ACTIVITY}
            detail={formatDate(`${entry.date}T00:00:00`)}
            gridClassName="grid-cols-[minmax(0,1fr)_minmax(0,180px)_120px_100px]"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Avatar name={nameOf(entry.employeeId)} size={32} />
              <span className="truncate">{nameOf(entry.employeeId)}</span>
            </div>
            <ActivityCell label="Time" value={`${entry.startTime} – ${entry.endTime}`} />
            <ActivityCell label="Duration" value={formatWorked(workedMinutes(entry))} />
          </ActivityRow>
        ))}
      </ActivityList>
    </>
  );
}
