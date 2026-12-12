'use client';

import { ReactNode, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';

interface AdvancedSectionProps {
  /** Opens by itself when something inside needs attention. */
  forceOpen?: boolean;
  children: ReactNode;
}

/**
 * The less used settings of an analysis, shut until asked for. Each setting is just a child, so
 * another one is added by putting it inside; nothing here needs to know what it is.
 */
export function AdvancedSection({ forceOpen, children }: AdvancedSectionProps) {
  const [open, setOpen] = useState(false);
  const shown = open || !!forceOpen;
  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        aria-expanded={shown}
        onClick={() => setOpen(!shown)}
        className="flex items-center gap-1 self-start text-sm font-medium text-gray-700 hover:text-gray-900"
      >
        {shown ? (
          <ChevronDown className="h-4 w-4" aria-hidden />
        ) : (
          <ChevronRight className="h-4 w-4" aria-hidden />
        )}
        Advanced
      </button>
      {shown && <div className="flex flex-col gap-3">{children}</div>}
    </div>
  );
}
