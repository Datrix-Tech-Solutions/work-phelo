import { Fragment, type ReactNode } from 'react';
import {
  Briefcase,
  Building2,
  Calendar,
  Coins,
  Globe,
  Mail,
  MapPin,
  Phone,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { Avatar } from '@/components/atoms/Avatar';
import { TableButton } from '@/components/atoms/TableButton';
import { SectionCard } from '@/components/molecules/shared/sectionCard';
import { StatusBadge } from '@/components/molecules/shared/StatusBadge';
import { cardClass, frostedAvatarStyle } from '@/lib/utils';
import type { Tenant, TenantUser } from '@/types/tenant';

const ICON_COLOR = 'var(--module-btn-bg, var(--color-brand))';

interface CompanyInformationTabProps {
  tenant: Tenant;
  admin?: TenantUser;
  onEditAdmin: () => void;
  /** Omit unless the administrator's invite is still pending. */
  onResendInvite?: () => void;
  isResendingInvite?: boolean;
}

export function CompanyInformationTab({
  tenant,
  admin,
  onEditAdmin,
  onResendInvite,
  isResendingInvite,
}: CompanyInformationTabProps) {
  const joined = new Date(tenant.createdAt).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const rows: { icon: LucideIcon; label: string; value?: string }[] = [
    { icon: Building2, label: 'Name', value: tenant.name },
    { icon: Briefcase, label: 'Industry', value: tenant.industry },
    { icon: Users, label: 'Size', value: tenant.size },
    { icon: Mail, label: 'Email', value: tenant.email },
    { icon: Phone, label: 'Contact', value: tenant.phone },
    { icon: Globe, label: 'Country', value: tenant.country },
    { icon: MapPin, label: 'Address', value: tenant.address },
    { icon: Coins, label: 'Currency', value: tenant.currency },
    { icon: Calendar, label: 'Date Created', value: joined },
  ];

  const strong = (text: string) => <span className="font-medium text-gray-900">{text}</span>;
  const clauses: ReactNode[] = [];
  if (tenant.address) clauses.push(<>operates in {strong(tenant.address)}</>);
  if (tenant.country) clauses.push(<>is based in {strong(tenant.country)}</>);
  if (tenant.size) clauses.push(<>has a company size of {strong(tenant.size)}</>);
  clauses.push(<>joined WorkPhelo on {strong(joined)}</>);

  return (
    <div className="flex flex-col lg:flex-row gap-6 items-start">
      <div className={cardClass('shrink-0 w-full lg:w-80 p-4')}>
        <h3 className="text-xs font-semibold text-(--module-btn-bg,var(--color-brand)) mb-2">
          Company Information
        </h3>
        <ul className="flex flex-col divide-y divide-gray-100">
          {rows
            .filter((row) => row.value)
            .map(({ icon: Icon, label, value }) => (
              <li key={label} className="flex items-start gap-2.5 py-2 first:pt-0 last:pb-0">
                <div
                  className="w-6 h-6 rounded-md flex items-center justify-center shrink-0 text-white backdrop-blur-sm border border-white/30"
                  style={frostedAvatarStyle(ICON_COLOR)}
                >
                  <Icon className="w-3 h-3" />
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] text-gray-400">{label}</p>
                  <p className="text-xs font-medium text-gray-900 wrap-break-word">{value}</p>
                </div>
              </li>
            ))}
        </ul>
      </div>

      <div className="flex-1 min-w-0 w-full flex flex-col gap-4">
        <SectionCard title="About">
          <p className="text-sm leading-relaxed text-gray-600">
            {strong(tenant.name)}{' '}
            {clauses.map((clause, i) => (
              <Fragment key={i}>
                {i === 0 ? '' : i === clauses.length - 1 ? ', and ' : ', '}
                {clause}
              </Fragment>
            ))}
            .
          </p>
        </SectionCard>

        <SectionCard
          title="Administrator"
          headerAction={
            <div className="flex items-center gap-3">
              {onResendInvite && (
                <TableButton
                  variant="orange"
                  onClick={onResendInvite}
                  isLoading={isResendingInvite}
                >
                  Resend Invite
                </TableButton>
              )}
              <TableButton variant="blue" onClick={onEditAdmin}>
                {admin ? 'Update Admin' : 'Assign Admin'}
              </TableButton>
            </div>
          }
        >
          {admin ? (
            <div className="flex items-center gap-3">
              <Avatar name={`${admin.firstName} ${admin.lastName}`} size="md" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-gray-900">
                  {admin.firstName} {admin.lastName}
                </p>
                <p className="truncate text-xs text-gray-500">{admin.email}</p>
              </div>
              <StatusBadge status={admin.status} />
            </div>
          ) : (
            <p className="text-center text-sm text-gray-400">No administrator assigned.</p>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
