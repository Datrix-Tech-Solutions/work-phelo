'use client';

import { useState } from 'react';
import { Check, Pencil, X } from 'lucide-react';
import { NumberField } from '@/components/atoms/NumberField';
import { TableButton } from '@/components/atoms/TableButton';
import { formatMoney } from '@/lib/timesheetTime';

interface Props {
  name: string;
  /** The member's own rate; 0 when they have none. */
  value: number;
  /** What they are valued at while they have none. */
  defaultRate: number;
  onSave: (rate: number) => void;
  /** Shown without the pencil. */
  readOnly?: boolean;
}

/**
 * A member's hourly rate, as text until the pencil is pressed. Saving puts it back to text; saved empty,
 * the member goes back to the project's rate.
 */
export function MemberRateField({ name, value, defaultRate, onSave, readOnly }: Props) {
  const [draft, setDraft] = useState<number | null>(null);

  if (draft === null) {
    return (
      <div className="flex items-center gap-3 min-w-0">
        {!readOnly && (
          <TableButton
            variant="blue"
            onClick={() => setDraft(value)}
            aria-label={`Edit rate for ${name}`}
            title="Edit rate"
          >
            <Pencil className="w-3.5 h-3.5" />
          </TableButton>
        )}
        <div className="flex flex-col leading-tight min-w-0">
          <span className="text-xs text-gray-700 truncate">
            {formatMoney(value > 0 ? value : defaultRate)}
          </span>
          {value === 0 && <span className="text-[10px] text-gray-400">Project rate</span>}
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <div className="w-28">
        <NumberField
          ariaLabel={`Hourly rate for ${name}`}
          value={draft}
          onChange={setDraft}
          placeholder={defaultRate.toFixed(2)}
          className="py-1.5"
        />
      </div>
      <TableButton
        variant="green"
        aria-label="Save rate"
        title="Save"
        onClick={() => {
          onSave(draft);
          setDraft(null);
        }}
      >
        <Check className="w-3.5 h-3.5" />
      </TableButton>
      <TableButton variant="gray" aria-label="Cancel" title="Cancel" onClick={() => setDraft(null)}>
        <X className="w-3.5 h-3.5" />
      </TableButton>
    </div>
  );
}
