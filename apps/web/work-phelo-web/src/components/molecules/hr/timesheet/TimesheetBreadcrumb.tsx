import { Fragment } from 'react';
import Link from 'next/link';
import { Icons } from '@/components/atoms/icons';

export interface Crumb {
  label: string;
  href: string;
}

interface Props {
  /** The pages passed through to get here, the list page first. */
  trail: Crumb[];
  current: string;
}

export function TimesheetBreadcrumb({ trail, current }: Props) {
  return (
    <nav className="flex flex-wrap items-center gap-2 text-sm text-gray-400">
      {trail.map((crumb) => (
        <Fragment key={crumb.href}>
          <Link href={crumb.href} className="hover:text-gray-700 transition-colors">
            {crumb.label}
          </Link>
          <Icons.ChevronRight className="w-5 h-5" />
        </Fragment>
      ))}
      <span className="text-gray-700 font-medium">{current}</span>
    </nav>
  );
}
