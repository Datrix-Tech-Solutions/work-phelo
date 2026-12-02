import {
  BarChart3,
  Clock,
  FolderKanban,
  HeartHandshake,
  LayoutDashboard,
  ListCheck,
} from 'lucide-react';
import { NavGroup } from '@/components/organisms/shared/Sidebar';
import { usePermission } from '@/hooks/hr/usePermission';
import { Permission } from '@/lib/permissionMap';

const DashboardIcon = () => <LayoutDashboard className="w-5 h-5" />;
const TimesheetsIcon = () => <Clock className="w-5 h-5" />;
const ApprovalsIcon = () => <ListCheck className="w-5 h-5" />;
const ProgrammesProjectsIcon = () => <FolderKanban className="w-5 h-5" />;
const ReportsIcon = () => <BarChart3 className="w-5 h-5" />;
const DonorsClientsIcon = () => <HeartHandshake className="w-5 h-5" />;

/** Time Sheet's own sidebar, same pattern as Projects/Payroll. */
export function useTimesheetSidebarGroups(tenantSlug: string): { groups: NavGroup[] } {
  const base = `/${tenantSlug}/hr/timesheet`;
  // Everyone's submitted time is for those allowed to see or decide it.
  const canSeeApprovals = usePermission(Permission.READ_TIME_APPROVALS);

  const item = (key: string, label: string, icon: React.ReactNode, enabled = true) => ({
    key,
    label,
    icon,
    href: `${base}/${key}`,
    enabled,
    active: true,
  });

  const groups: NavGroup[] = [
    {
      label: 'Time Sheet',
      items: [
        item('dashboard', 'Dashboard', <DashboardIcon />),
        item('timesheets', 'Timesheets', <TimesheetsIcon />),
        item('approvals', 'Approvals', <ApprovalsIcon />, canSeeApprovals),
        item('programmes-projects', 'Programmes & Projects', <ProgrammesProjectsIcon />),
        item('donors-clients', 'Donors & Clients', <DonorsClientsIcon />),
        item('reports', 'Reports', <ReportsIcon />),
      ],
    },
  ];

  return { groups };
}
