import { SearchSelect } from '@/components/atoms/SearchSelect';

const OPTIONS = [10, 15, 25, 50, 100].map((n) => ({ value: String(n), label: `${n} rows` }));

export function RowsPerPageSelect({
  value,
  onChange,
}: {
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="w-32">
      <SearchSelect
        size="sm"
        placeholder="Rows"
        options={OPTIONS}
        value={String(value)}
        onChange={(v) => v && onChange(Number(v))}
      />
    </div>
  );
}
