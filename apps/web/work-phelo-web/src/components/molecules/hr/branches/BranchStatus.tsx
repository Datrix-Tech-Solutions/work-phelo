import { Badge } from '@/components/atoms/Badge';

interface Props {
  count: number;
  isActive: boolean;
}

export function BranchStatus({ count, isActive }: Props) {
  if (!isActive) return <Badge variant="neutral" label="Inactive" />;
  if (count === 0) return <Badge variant="warning" label="Empty" />;
  return <Badge variant="success" label="Active" />;
}

export function HeadOfficeTag() {
  return (
    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-brand/10 text-brand shrink-0">
      Head Office
    </span>
  );
}
