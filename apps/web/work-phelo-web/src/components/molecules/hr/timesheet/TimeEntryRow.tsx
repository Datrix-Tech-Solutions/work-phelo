import { Trash2 } from 'lucide-react';
import { CreatableOption, CreatableSearchSelect } from '@/components/atoms/CreatableSearchSelect';
import { Input } from '@/components/atoms/Input';
import { SearchSelect, SearchSelectOption } from '@/components/atoms/SearchSelect';
import { formatWorked, isEndBeforeStart, workedMinutes } from '@/lib/timesheetTime';
import { cn } from '@/lib/utils';

export interface TimeEntryDraft {
  id: number;
  /** The saved entry the row is changing. */
  entryId?: string;
  programmeId: string;
  activity: string;
  /** HH:mm, 24-hour. */
  startTime: string;
  endTime: string;
}

interface Props {
  entry: TimeEntryDraft;
  projectOptions: SearchSelectOption[];
  /** The activities of the selected project. */
  activityOptions: CreatableOption[];
  onChange: (entry: TimeEntryDraft) => void;
  /** Left out when the row can't be removed. */
  onRemove?: () => void;
}

export function TimeEntryRow({
  entry,
  projectOptions,
  activityOptions,
  onChange,
  onRemove,
}: Props) {
  const set = (changes: Partial<TimeEntryDraft>) => onChange({ ...entry, ...changes });

  return (
    <div className="grid grid-cols-2 gap-3 items-start rounded-xl border border-gray-200 p-3 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1.5fr)_8rem_8rem_5rem_2rem]">
      <div className="col-span-2 md:col-span-1">
        <SearchSelect
          label="Project"
          placeholder="Select a project"
          options={projectOptions}
          value={entry.programmeId}
          // Activities belong to a project, so the one picked for the last project is cleared.
          onChange={(programmeId) => {
            // Picking the same project again keeps the activity.
            if (programmeId !== entry.programmeId) set({ programmeId, activity: '' });
          }}
        />
      </div>
      <div className="col-span-2 md:col-span-1">
        <CreatableSearchSelect
          label="Activity"
          placeholder={
            entry.programmeId ? 'Select or create an activity' : 'Select a project first'
          }
          options={activityOptions}
          value={entry.activity}
          onChange={(activity) => set({ activity })}
          disabled={!entry.programmeId}
        />
      </div>
      <Input
        label="Start Time"
        type="time"
        value={entry.startTime}
        onChange={(e) => set({ startTime: e.target.value })}
      />
      <Input
        label="End Time"
        type="time"
        value={entry.endTime}
        onChange={(e) => set({ endTime: e.target.value })}
        error={isEndBeforeStart(entry) ? 'Before start' : undefined}
      />
      <div className="flex flex-col gap-(--field-label-gap,0.125rem)">
        <span className="text-sm font-bold text-gray-900">Duration</span>
        <span className="py-2 text-sm text-gray-700">{formatWorked(workedMinutes(entry))}</span>
      </div>
      <button
        type="button"
        onClick={onRemove}
        disabled={!onRemove}
        aria-label="Remove project"
        className={cn(
          'mt-6 justify-self-end p-2 rounded-lg text-gray-400 transition-colors',
          onRemove ? 'hover:text-red-600 hover:bg-red-50' : 'invisible',
        )}
      >
        <Trash2 className="w-4 h-4" />
      </button>
    </div>
  );
}
