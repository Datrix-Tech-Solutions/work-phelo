'use client';

import { ChevronRight } from 'lucide-react';
import { cardClass, cn } from '@/lib/utils';

interface ListSectionProps {
  title: React.ReactNode;
  /** Shown after the title, e.g. the dates and state of a sprint. */
  meta?: React.ReactNode;
  count: number;
  /** What one row is called, singular then plural. */
  noun?: [string, string];
  collapsed: boolean;
  onToggle: () => void;
  actions?: React.ReactNode;
  children: React.ReactNode;
}

/** A collapsible group of list rows: a header you click to fold it, and its rows below. */
export function ListSection({
  title,
  meta,
  count,
  noun = ['task', 'tasks'],
  collapsed,
  onToggle,
  actions,
  children,
}: ListSectionProps) {
  return (
    // shrink-0: with overflow hidden, a flex column would otherwise squash the card and cut its rows.
    <section className={cardClass('overflow-hidden shrink-0')}>
      <div
        role="button"
        tabIndex={0}
        aria-expanded={!collapsed}
        onClick={onToggle}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onToggle();
          }
        }}
        className="flex items-center gap-3 px-4 py-1 min-h-10 cursor-pointer hover:bg-gray-50 transition-colors"
      >
        <ChevronRight
          className={cn(
            'w-4 h-4 shrink-0 text-gray-400 transition-transform',
            !collapsed && 'rotate-90',
          )}
        />
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          <span className="text-sm font-semibold text-gray-900">{title}</span>
          {meta}
          <span className="text-xs text-gray-400">
            {count} {noun[count === 1 ? 0 : 1]}
          </span>
        </div>
        {actions && (
          <div
            className="ml-auto flex items-center gap-3 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            {actions}
          </div>
        )}
      </div>
      {!collapsed && children}
    </section>
  );
}

interface ListRowProps {
  /** The icon or avatar before the heading. */
  leading: React.ReactNode;
  /** The row's name and any line under it. */
  heading: React.ReactNode;
  /** The grid for the columns after the heading; give every row of a list the same one. */
  gridClassName: string;
  /** Makes the whole row clickable. */
  onClick?: () => void;
  children?: React.ReactNode;
}

/** One row of a list: the heading with its icon, then the columns. */
export function ListRow({ leading, heading, gridClassName, onClick, children }: ListRowProps) {
  return (
    <div
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter') onClick();
            }
          : undefined
      }
      className={cn(
        'grid items-center gap-x-4 px-4 py-1 border-t border-gray-100 text-sm text-gray-800',
        onClick && 'cursor-pointer hover:bg-gray-50 transition-colors',
        gridClassName,
      )}
    >
      <div className="flex items-center gap-3 min-w-0">
        {leading}
        <div className="min-w-0">{heading}</div>
      </div>
      {children}
    </div>
  );
}

/** A small labelled value, since the rows have no column headers. */
export function ListCell({
  label,
  value,
  danger,
}: {
  label: string;
  value: string;
  /** Shows the value in red, e.g. a date that has passed. */
  danger?: boolean;
}) {
  return (
    <div className="flex flex-col leading-tight min-w-0">
      <span className="text-[10px] font-medium uppercase tracking-wide text-gray-400">{label}</span>
      <span className={cn('text-xs truncate', danger ? 'text-red-500' : 'text-gray-700')}>
        {value}
      </span>
    </div>
  );
}
