'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { useDropdownPosition } from '@/hooks';
import { toDateKey } from '@/lib/timesheetTime';
import { cardClass, cn, popupClass } from '@/lib/utils';

/** How far back and ahead of this year the list goes. */
const YEARS_BACK = 5;
const YEARS_AHEAD = 2;
const MAX_LIST_HEIGHT = 256;
const ARROW_CLASS = 'text-gray-400 hover:text-gray-700 transition-colors p-0.5';

interface Props {
  /** The first day of the month shown; paging by year keeps its month. */
  month: Date;
  onChange: (month: Date) => void;
  /** What the arrows step by and the list offers. */
  unit?: 'month' | 'year';
  /** A line under each choice in the list; the key is YYYY-MM, or YYYY for years. */
  describePeriod: (key: string) => string;
}

/** The arrows of the week selector, with a month or year that opens a searchable list. */
export function MonthSelector({ month, onChange, unit = 'month', describePeriod }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlighted, setHighlighted] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();
  const { pos, updatePos } = useDropdownPosition(open, containerRef);

  const byYear = unit === 'year';
  const toKey = (date: Date) => toDateKey(date).slice(0, byYear ? 4 : 7);
  const format = (date: Date) =>
    date.toLocaleDateString('en-US', { month: byYear ? undefined : 'long', year: 'numeric' });
  const selectedKey = toKey(month);

  // The arrows can go past the usual years, so the list stretches to the one shown.
  const thisYear = new Date().getFullYear();
  const firstYear = Math.min(thisYear - YEARS_BACK, month.getFullYear());
  const lastYear = Math.max(thisYear + YEARS_AHEAD, month.getFullYear());
  const yearCount = lastYear - firstYear + 1;
  const periods = Array.from({ length: byYear ? yearCount : yearCount * 12 }, (_, i) =>
    byYear ? new Date(firstYear + i, month.getMonth(), 1) : new Date(firstYear, i, 1),
  );
  const filtered = periods.filter((p) =>
    format(p).toLowerCase().includes(query.trim().toLowerCase()),
  );

  const shift = (step: 1 | -1) =>
    onChange(new Date(month.getFullYear(), month.getMonth() + step * (byYear ? 12 : 1), 1));

  const openList = () => {
    updatePos();
    setQuery('');
    setHighlighted(periods.findIndex((p) => toKey(p) === selectedKey));
    setOpen(true);
  };

  const choose = (date: Date) => {
    onChange(date);
    setOpen(false);
  };

  // The list is portaled to <body>, so it is checked separately from the selector.
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      const target = e.target as Node;
      if (containerRef.current?.contains(target)) return;
      if (dropdownRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  // Opens with the month being viewed at the top.
  useLayoutEffect(() => {
    const list = listRef.current;
    const selected = list?.querySelector('[aria-selected="true"]');
    if (!list || !selected) return;
    list.scrollTop += selected.getBoundingClientRect().top - list.getBoundingClientRect().top;
  }, [open]);

  useEffect(() => {
    listRef.current?.children[highlighted]?.scrollIntoView({ block: 'nearest' });
  }, [highlighted]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setHighlighted((i) => Math.min(filtered.length - 1, Math.max(0, i + step)));
    } else if (e.key === 'Enter' && filtered[highlighted]) {
      e.preventDefault();
      choose(filtered[highlighted]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <div ref={containerRef} className={cardClass('flex items-center gap-2 px-4 py-2.5 shrink-0')}>
      <button
        type="button"
        onClick={() => shift(-1)}
        className={ARROW_CLASS}
        aria-label={`Previous ${unit}`}
      >
        <ChevronLeft className="w-4 h-4" />
      </button>
      <button
        type="button"
        onClick={() => (open ? setOpen(false) : openList())}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex min-w-45 items-center justify-center gap-1 text-sm font-semibold text-gray-800 hover:text-brand transition-colors"
      >
        {format(month)}
        <ChevronDown className={cn('w-3.5 h-3.5 transition-transform', open && 'rotate-180')} />
      </button>
      <button
        type="button"
        onClick={() => shift(1)}
        className={ARROW_CLASS}
        aria-label={`Next ${unit}`}
      >
        <ChevronRight className="w-4 h-4" />
      </button>

      {open &&
        createPortal(
          <div
            ref={dropdownRef}
            style={{
              position: 'fixed',
              top: pos.top,
              bottom: pos.bottom,
              left: pos.left,
              width: pos.width,
            }}
            className="z-50"
          >
            <div className={popupClass('overflow-hidden')}>
              <input
                autoFocus
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setHighlighted(0);
                }}
                onKeyDown={handleKeyDown}
                placeholder={`Search ${unit}...`}
                role="combobox"
                aria-expanded
                aria-controls={listboxId}
                className="w-full border-b border-gray-200 bg-transparent px-4 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none"
              />
              <div
                ref={listRef}
                id={listboxId}
                role="listbox"
                className="overflow-y-auto py-1"
                style={{ maxHeight: Math.min(MAX_LIST_HEIGHT, pos.maxHeight) }}
              >
                {filtered.map((date, i) => {
                  const key = toKey(date);
                  return (
                    <button
                      key={key}
                      type="button"
                      role="option"
                      aria-selected={key === selectedKey}
                      onMouseEnter={() => setHighlighted(i)}
                      onClick={() => choose(date)}
                      className={cn(
                        'flex w-full flex-col px-4 py-2 text-left text-sm',
                        key === selectedKey
                          ? 'bg-brand-tint text-brand font-medium'
                          : cn('text-gray-900', i === highlighted && 'bg-gray-300'),
                      )}
                    >
                      {format(date)}
                      <span className="text-xs text-gray-400">{describePeriod(key)}</span>
                    </button>
                  );
                })}
                {filtered.length === 0 && (
                  <p className="px-4 py-3 text-center text-sm text-gray-400">No results found</p>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
