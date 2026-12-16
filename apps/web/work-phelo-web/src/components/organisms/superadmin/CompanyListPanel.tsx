import { Avatar } from '@/components/atoms/Avatar';
import { StatusBadge } from '@/components/molecules/shared/StatusBadge';
import { SidePanel } from '@/components/organisms/shared/SidePanel';
import type { Company } from '@/types/tenant';

interface CompanyListPanelProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  emptyMessage: string;
  companies: Company[];
  onSelect: (company: Company) => void;
}

/** The companies behind a dashboard figure; picking one opens it. */
export function CompanyListPanel({
  isOpen,
  onClose,
  title,
  emptyMessage,
  companies,
  onSelect,
}: CompanyListPanelProps) {
  return (
    <SidePanel
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      description={`${companies.length} ${companies.length === 1 ? 'company' : 'companies'}`}
      width="sm:w-[480px]"
    >
      {companies.length === 0 ? (
        <p className="py-8 text-center text-sm text-gray-400">{emptyMessage}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-gray-100">
          {companies.map((company) => (
            <li key={company.id}>
              <button
                type="button"
                onClick={() => onSelect(company)}
                className="flex w-full items-center gap-3 rounded-input px-2 py-3 text-left transition-colors hover:bg-gray-50"
              >
                <Avatar name={company.name} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-gray-900">
                    {company.name}
                  </span>
                  <span className="block truncate text-xs text-gray-400">
                    {[company.industry, company.dateCreated].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <StatusBadge status={company.status} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </SidePanel>
  );
}
