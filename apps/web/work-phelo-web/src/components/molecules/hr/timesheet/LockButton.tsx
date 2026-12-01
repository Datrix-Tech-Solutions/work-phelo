import { Lock, LockOpen } from 'lucide-react';
import { Button } from '@/components/atoms/Button';
import { cn } from '@/lib/utils';

interface Props {
  locked: boolean;
  /** What is locked, e.g. "Week". */
  what?: string;
  disabled?: boolean;
  className?: string;
  onClick: () => void;
}

export function LockButton({ locked, what, disabled, className, onClick }: Props) {
  const Icon = locked ? LockOpen : Lock;
  return (
    <Button
      variant="outline"
      className={cn('gap-1.5', className)}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon className="w-4 h-4" />
      {locked ? 'Unlock' : 'Lock'}
      {what && ` ${what}`}
    </Button>
  );
}
