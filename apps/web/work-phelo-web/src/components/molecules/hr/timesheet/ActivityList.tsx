'use client';

import { useState } from 'react';
import { ListCell, ListRow, ListSection } from '@/components/molecules/shared/ListSection';
import { cn } from '@/lib/utils';

interface ListProps {
  title: string;
  count: number;
  /** What one row is called, e.g. "entry" / "entries". */
  noun: [string, string];
  emptyMessage: string;
  children: React.ReactNode;
  /** The last line of the list, e.g. a row to add to it. */
  footer?: React.ReactNode;
}

/** A collapsible group of rows: the shared list section, with its own fold state and empty message. */
export function ActivityList({ title, count, noun, emptyMessage, children, footer }: ListProps) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <ListSection
      title={title}
      count={count}
      noun={noun}
      collapsed={collapsed}
      onToggle={() => setCollapsed((c) => !c)}
    >
      {/* The rows scroll sideways on a narrow screen rather than being cut off. */}
      <div className="overflow-x-auto [&>*]:min-w-[40rem]">
        {count > 0 ? (
          children
        ) : (
          <p className="px-4 py-4 border-t border-gray-100 text-sm text-gray-400">{emptyMessage}</p>
        )}
        {footer}
      </div>
    </ListSection>
  );
}

interface RowProps {
  icon?: React.ReactNode;
  /** Replaces the icon, e.g. with an avatar. */
  leading?: React.ReactNode;
  name: string;
  detail?: string;
  /** The columns after the name; give the same grid to every row of a list. */
  gridClassName: string;
  onClick?: () => void;
  /** Strikes the name through, e.g. a completed activity. */
  done?: boolean;
  children: React.ReactNode;
}

export function ActivityRow({
  icon,
  leading,
  name,
  detail,
  gridClassName,
  onClick,
  done,
  children,
}: RowProps) {
  return (
    <ListRow
      onClick={onClick}
      gridClassName={gridClassName}
      leading={
        leading ?? (
          <span className="flex w-8 h-8 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-blue-600">
            {icon}
          </span>
        )
      }
      heading={
        <>
          <p
            className={cn(
              'font-medium text-gray-900 truncate',
              done && 'line-through text-gray-400',
            )}
          >
            {name}
          </p>
          {detail && <p className="text-xs text-gray-400 mt-0.5 truncate">{detail}</p>}
        </>
      }
    >
      {children}
    </ListRow>
  );
}

export const ActivityCell = ListCell;
