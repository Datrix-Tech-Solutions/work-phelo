'use client';

import { useState } from 'react';
import { Button } from '@/components/atoms/Button';
import { MultiSelect } from '@/components/atoms/MultiSelect';
import {
  TimePeriodFields,
  useTimePeriod,
} from '@/components/molecules/hr/timesheet/TimePeriodFields';
import { Modal } from '@/components/organisms/shared/Modal';
import { useMyProfile } from '@/hooks/hr/useEmployees';
import { useTimeSheetRecords } from '@/hooks/hr/useTimeSheetRecords';
import { useToast } from '@/hooks/useToast';
import { api } from '@/lib/api';
import { downloadCsv } from '@/lib/downloadCsv';
import { formatWorked, workedMinutes } from '@/lib/timesheetTime';
import type { TimeEntry } from '@/types/timesheet';

const STATUS = { PENDING: 'Awaiting approval', APPROVED: 'Approved' } as const;

interface Props {
  onClose: () => void;
}

/** Your own time as a CSV, for the projects and the period picked. Mount it only while it is open. */
export function ExportMyTimeModal({ onClose }: Props) {
  const toast = useToast();
  const { data: me } = useMyProfile();
  const { programmes } = useTimeSheetRecords();
  const period = useTimePeriod();
  // Every project of yours until some are picked.
  const [picked, setPicked] = useState<string[] | null>(null);
  const [exporting, setExporting] = useState(false);

  const mine = programmes.filter(
    (p) => !!me && (p.managerId === me.id || p.memberIds.includes(me.id)),
  );
  const options = mine.map((p) => ({ value: p.id, label: p.name }));
  const selected = picked ?? mine.map((p) => p.id);

  const exportTime = async () => {
    if (!me) return;
    setExporting(true);
    try {
      const { data } = await api.get<TimeEntry[]>('/hr/timesheet/entries', {
        params: { ...period.range, employeeId: me.id },
      });
      const names = new Map(programmes.map((p) => [p.id, p.name]));
      const entries = data.filter((e) => selected.includes(e.programmeId));
      if (!entries.length) {
        toast.error('You have no time on these projects in this period');
        return;
      }
      downloadCsv(`my-time-${period.range.from}-to-${period.range.to}.csv`, [
        ['Date', 'Project', 'Activity', 'Start', 'End', 'Hours', 'Status'],
        ...entries.map((e) => [
          e.date,
          names.get(e.programmeId) ?? '',
          e.activity,
          e.startTime,
          e.endTime,
          (workedMinutes(e) / 60).toFixed(2),
          e.approval ? STATUS[e.approval] : 'Not submitted',
        ]),
        [],
        [
          'Total',
          '',
          '',
          '',
          '',
          (entries.reduce((sum, e) => sum + workedMinutes(e), 0) / 60).toFixed(2),
        ],
      ]);
      toast.success(
        `Exported ${formatWorked(entries.reduce((sum, e) => sum + workedMinutes(e), 0))}`,
      );
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Your time could not be exported');
    } finally {
      setExporting(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={exporting ? () => {} : onClose}
      title="Export My Time"
      description="Choose the projects and the period to export as a CSV file."
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={exporting}>
            Cancel
          </Button>
          <Button
            onClick={exportTime}
            disabled={!me || !selected.length || !period.valid}
            isLoading={exporting}
            loadingText="Exporting…"
          >
            Export
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <MultiSelect
          label="Projects"
          placeholder="Select projects…"
          options={options}
          value={selected}
          onChange={setPicked}
        />
        <div className="flex flex-wrap items-end gap-4">
          <TimePeriodFields period={period} />
        </div>
      </div>
    </Modal>
  );
}
