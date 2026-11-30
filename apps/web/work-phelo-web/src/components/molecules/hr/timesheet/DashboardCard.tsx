import { cardClass, cn } from '@/lib/utils';

interface Props {
  title: string;
  subtitle: string;
  /** Shown at the right of the heading, e.g. a toggle. */
  action?: React.ReactNode;
  /** Shown instead of the content when there is nothing to list. */
  emptyText?: string;
  isEmpty?: boolean;
  /** For charts, whose tooltips reach outside the card: the content doesn't scroll or clip. */
  allowOverflow?: boolean;
  className?: string;
  children: React.ReactNode;
}

/** A dashboard panel with a fixed height, whose content scrolls. */
export function DashboardCard({
  title,
  subtitle,
  action,
  emptyText,
  isEmpty,
  allowOverflow,
  className,
  children,
}: Props) {
  return (
    <section
      className={cn(
        cardClass('flex flex-col gap-2 p-3 h-80', 'glass'),
        // Raised while hovered, so a tooltip isn't hidden behind the card above it.
        allowOverflow && 'relative hover:z-20',
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col min-w-0">
          <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
          <span className="text-xs text-gray-400">{subtitle}</span>
        </div>
        {action}
      </div>
      <div className={cn('flex-1 min-h-0', !allowOverflow && 'overflow-y-auto')}>
        {isEmpty ? (
          <div className="flex h-full items-center justify-center text-sm text-gray-400">
            {emptyText}
          </div>
        ) : (
          children
        )}
      </div>
    </section>
  );
}
