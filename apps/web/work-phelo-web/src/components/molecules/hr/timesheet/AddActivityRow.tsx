'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { inputClass } from '@/lib/utils';

interface Props {
  /** Names already in the list, whatever their case. */
  existing: string[];
  onAdd: (name: string) => void;
}

/** The last line of the activities: type a name and press Enter. */
export function AddActivityRow({ existing, onAdd }: Props) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');

  const submit = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (existing.some((e) => e.toLowerCase() === trimmed.toLowerCase())) {
      return setError('That activity is already in the list');
    }
    onAdd(trimmed);
    setName('');
  };

  return (
    <div className="px-4 py-2 border-t border-gray-100">
      <div className="relative max-w-md">
        <Plus className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
        <input
          type="text"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setError('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit();
          }}
          placeholder="Add an activity and press Enter to add"
          aria-label="Add an activity"
          className={inputClass(error || undefined, 'pl-9')}
        />
      </div>
      {error && <p className="mt-1 text-xs text-red-500">{error}</p>}
    </div>
  );
}
