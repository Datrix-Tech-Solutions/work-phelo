import { Button } from '@/components/atoms/Button';
import { formatTimesheetPeriod, TimesheetView } from '@/lib/timesheetPeriod';

interface Props {
  view: TimesheetView;
  /** Any day within the period shown. */
  date: Date;
  onToday: (today: Date) => void;
}

/** Back to the period holding today; unavailable while it is the one shown. */
export function TodayButton({ view, date, onToday }: Props) {
  const isShown = formatTimesheetPeriod(view, date) === formatTimesheetPeriod(view, new Date());

  return (
    <Button size="sm" variant="outline" disabled={isShown} onClick={() => onToday(new Date())}>
      Today
    </Button>
  );
}
