import { NavGroup } from '@/components/organisms/shared/Sidebar';

import {
  Users,
  DollarSign,
  Handshake,
  House,
  Settings,
  UserCircle,
  Megaphone,
  Briefcase,
  Wallet,
  LayoutDashboard,
  FileBarChart,
  // Trophy,
  // CalendarRange,
  // FolderKanban,
  // Package,
} from 'lucide-react';

/* ── Icons ── */
const DashboardIcon = () => <House className="w-5 h-5" />;
const HrDashboardIcon = () => <LayoutDashboard className="w-5 h-5" />;
const ProfileIcon = () => <UserCircle className="w-5 h-5" />;
const TeamIcon = () => <Users className="w-5 h-5" />;
const SettingsIcon = () => <Settings className="w-5 h-5" />;
const ReportsIcon = () => <FileBarChart className="w-5 h-5" />;
const PayrollIcon = () => <Wallet className="w-5 h-5" />;
// const AppraisalIcon = () => <Trophy className="w-5 h-5" />;
// const LeaveIcon = () => <CalendarRange className="w-5 h-5" />;
// const ProjectsIcon = () => <FolderKanban className="w-5 h-5" />;
// const AssetsIcon = () => <Package className="w-5 h-5" />;
const HrIcon = () => <Users className="w-5 h-5" />;
const AccountingIcon = () => <DollarSign className="w-5 h-5" />;
const OperationsIcon = () => <Handshake className="w-5 h-5" />;
const MarketingIcon = () => <Megaphone className="w-5 h-5" />;
const RecruitmentIcon = () => <Briefcase className="w-5 h-5" />;

export const HR_NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      {
        key: 'hr-dashboard',
        label: 'Dashboard',
        icon: <HrDashboardIcon />,
        href: 'dashboard',
        enabled: true,
        active: true,
      },
      {
        key: 'dashboard',
        label: 'Home',
        icon: <DashboardIcon />,
        href: 'home',
        enabled: true,
        active: true,
        exact: true,
      },
      {
        key: 'profile',
        label: 'Profile',
        icon: <ProfileIcon />,
        href: 'profile',
        enabled: true,
        active: true,
      },
      {
        key: 'employees',
        label: 'My Team',
        icon: <TeamIcon />,
        href: 'employees',
        enabled: true,
        active: true,
      },
    ],
  },
  {
    label: 'Management',
    items: [
      {
        key: 'recruitment',
        label: 'Hiring',
        icon: <RecruitmentIcon />,
        href: 'recruitment',
        enabled: true,
        active: true,
      },
      {
        key: 'payroll',
        label: 'Payroll',
        icon: <PayrollIcon />,
        href: 'payroll',
        enabled: true,
        active: true,
      },
      // {
      //   key: 'appraisal',
      //   label: 'Performance',
      //   icon: <AppraisalIcon />,
      //   href: 'appraisal',
      //   enabled: true,
      //   active: true,
      // },
      // {
      //   key: 'leave',
      //   label: 'Leave Management',
      //   icon: <LeaveIcon />,
      //   href: 'leave',
      //   enabled: true,
      //   active: true,
      // },
      // {
      //   key: 'projects',
      //   label: 'Project Management',
      //   icon: <ProjectsIcon />,
      //   href: 'projects',
      //   enabled: true,
      //   active: true,
      // },
      // {
      //   key: 'assets',
      //   label: 'Asset Management',
      //   icon: <AssetsIcon />,
      //   href: 'assets',
      //   enabled: true,
      //   active: true,
      // },
      {
        key: 'reports',
        label: 'Analytics',
        icon: <ReportsIcon />,
        href: 'analytics',
        enabled: true,
        active: true,
      },
      {
        key: 'management',
        label: 'HR Settings',
        icon: <SettingsIcon />,
        href: 'hrmanagement',
        enabled: true,
        active: true,
      },
    ],
  },
  {
    label: 'Modules',
    items: [
      {
        key: 'hr',
        label: 'Human Resource',
        icon: <HrIcon />,
        href: '/hr',
        enabled: true,
        active: true,
      },
      {
        key: 'marketing',
        label: 'Marketing',
        icon: <MarketingIcon />,
        href: '/marketing',
        enabled: true,
        active: true,
      },
      {
        key: 'accounting',
        label: 'Accounting',
        icon: <AccountingIcon />,
        href: '/accounting',
        enabled: true,
        active: true,
      },

      {
        key: 'operations',
        label: 'Reinsurance',
        icon: <OperationsIcon />,
        href: '/operations',
        enabled: true,
        active: true,
      },
    ],
  },
];

/** HR_NAV_GROUPS entries that show as top-nav tabs inside HR (each opens its own layout and sidebar). */
export const HR_TAB_KEYS: readonly string[] = [
  'recruitment',
  'payroll',
  'appraisal',
  'leave',
  'projects',
  'assets',
];
