'use client';

import { useId } from 'react';
import { cn } from '@/lib/utils';

interface Props<T extends string> {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string; description: string }[];
}

/** A choice of one, each option with a line saying what it means. */
export function OptionRadioGroup<T extends string>({ label, value, onChange, options }: Props<T>) {
  const name = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-bold text-gray-900">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex flex-col gap-2">
        {options.map((option) => (
          <label
            key={option.value}
            className={cn(
              'flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors',
              value === option.value
                ? 'border-brand bg-brand-tint'
                : 'border-gray-200 hover:bg-gray-50',
            )}
          >
            <input
              type="radio"
              name={name}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="mt-0.5 h-4 w-4 accent-brand"
            />
            <span className="flex flex-col">
              <span className="text-sm font-semibold text-gray-900">{option.label}</span>
              <span className="text-xs text-gray-500">{option.description}</span>
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}
