'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Copy, MoreHorizontal, Pencil, RefreshCw, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { LayoutHeight, LayoutPlaces } from '@/types/reports';

const WIDTHS: { label: string; value: LayoutPlaces | undefined }[] = [
  { label: 'Automatic', value: undefined },
  { label: 'Narrow', value: 1 },
  { label: 'Wide', value: 1.5 },
  { label: 'Wider', value: 2 },
];

const HEIGHTS: { label: string; value: LayoutHeight | undefined }[] = [
  { label: 'Automatic', value: undefined },
  { label: 'Short', value: 240 },
  { label: 'Medium', value: 360 },
  { label: 'Tall', value: 480 },
];

interface AnalysisMenuProps {
  /** For the screen reader: which analysis the menu is for. */
  name: string;
  /** Only charts have a width to choose; a table always takes the row. */
  isChart: boolean;
  places: LayoutPlaces | undefined;
  height: LayoutHeight | undefined;
  canDuplicate: boolean;
  onEdit: () => void;
  onDuplicate: () => void;
  onRefresh: () => void;
  onRemove: () => void;
  onPlaces: (places: LayoutPlaces | undefined) => void;
  onHeight: (height: LayoutHeight | undefined) => void;
}

const ITEM =
  'flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm text-gray-900 hover:bg-gray-100 disabled:text-gray-400 disabled:hover:bg-transparent';

/** What can be done to one analysis of a report, without touching the others. */
export function AnalysisMenu({
  name,
  isChart,
  places,
  height,
  canDuplicate,
  onEdit,
  onDuplicate,
  onRefresh,
  onRemove,
  onPlaces,
  onHeight,
}: AnalysisMenuProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const choose = (action: () => void) => () => {
    setOpen(false);
    action();
  };

  return (
    <div ref={root} className="absolute top-1.5 right-1.5 z-30">
      <button
        type="button"
        aria-label={`Options for ${name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className={cn(
          'rounded-md p-1 text-gray-500 hover:bg-gray-100 hover:text-gray-900 focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100',
          open ? 'bg-gray-100 opacity-100' : 'opacity-0',
        )}
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute top-full right-0 mt-1 w-48 rounded-lg border border-gray-200 bg-white py-1 shadow-lg"
        >
          <button type="button" role="menuitem" className={ITEM} onClick={choose(onEdit)}>
            <Pencil className="h-4 w-4" aria-hidden /> Edit
          </button>
          <button type="button" role="menuitem" className={ITEM} onClick={choose(onRefresh)}>
            <RefreshCw className="h-4 w-4" aria-hidden /> Refresh
          </button>
          <button
            type="button"
            role="menuitem"
            className={ITEM}
            disabled={!canDuplicate}
            onClick={choose(onDuplicate)}
          >
            <Copy className="h-4 w-4" aria-hidden /> Duplicate
          </button>

          {isChart && (
            <>
              <div className="my-1 border-t border-gray-100" />
              <p className="px-3 pt-1 pb-0.5 text-xs font-semibold text-gray-500">Width</p>
              {WIDTHS.map(({ label, value }) => (
                <button
                  key={label}
                  type="button"
                  role="menuitemradio"
                  aria-checked={places === value}
                  className={ITEM}
                  onClick={choose(() => onPlaces(value))}
                >
                  <span className="flex h-4 w-4 items-center justify-center">
                    {places === value && <Check className="h-4 w-4" aria-hidden />}
                  </span>
                  {label}
                </button>
              ))}
              <p className="px-3 pt-1 pb-0.5 text-xs font-semibold text-gray-500">Height</p>
              {HEIGHTS.map(({ label, value }) => (
                <button
                  key={label}
                  type="button"
                  role="menuitemradio"
                  aria-checked={height === value}
                  className={ITEM}
                  onClick={choose(() => onHeight(value))}
                >
                  <span className="flex h-4 w-4 items-center justify-center">
                    {height === value && <Check className="h-4 w-4" aria-hidden />}
                  </span>
                  {label}
                </button>
              ))}
            </>
          )}

          <div className="my-1 border-t border-gray-100" />
          <button
            type="button"
            role="menuitem"
            className={cn(ITEM, 'text-red-600')}
            onClick={choose(onRemove)}
          >
            <Trash2 className="h-4 w-4" aria-hidden /> Remove
          </button>
        </div>
      )}
    </div>
  );
}
