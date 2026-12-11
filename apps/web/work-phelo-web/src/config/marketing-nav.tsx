import { NavGroup } from '@/components/organisms/shared/Sidebar';

import {
  BookSearch,
  Megaphone,
  SlidersHorizontal,
  ClipboardClock,
  ClipboardList,
  Handshake,
  Target,
  LayoutDashboard,
  Truck,
  SquareUser,
  UserKey,
  LayoutPanelTop,
  FileBarChart,
  ChartColumn,
} from 'lucide-react';

const DashboardIcon = () => <LayoutDashboard className="w-5 h-5" />;
const SIcon = () => <LayoutPanelTop className="w-5 h-5" />;

const ProspectIcon = () => <Handshake className="w-5 h-5" />;
const AppointmentIcon = () => <ClipboardClock className="w-5 h-5" />;
const RequestsIcon = () => <ClipboardList className="w-5 h-5" />;
const TransportOfficersIcon = () => <SquareUser className="w-5 h-5" />;
const FleetIcon = () => <Truck className="w-5 h-5" />;

const CampaignManagementIcon = () => <SlidersHorizontal className="w-5 h-5" />;
const TargetsIcon = () => <Target className="w-5 h-5" />;
const CampaignsIcon = () => <Megaphone className="w-5 h-5" />;

const ReportsIcon = () => <FileBarChart className="w-5 h-5" />;
const AnalyticsIcon = () => <ChartColumn className="w-5 h-5" />;
const UserManagementIcon = () => <UserKey className="w-5 h-5" />;

const ProspectingIcon = () => <BookSearch className="w-5 h-5" />;

export const MARKETING_NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      {
        key: 'dashboard',
        label: 'Dashboard',
        icon: <DashboardIcon />,
        href: 'dashboard',
        enabled: true,
        active: true,
      },
    ],
  },
  {
    label: 'Campaign',
    items: [
      {
        key: 'campaigns',
        label: 'Campaigns',
        icon: <CampaignsIcon />,
        href: 'campaigns',
        enabled: true,
        active: true,
      },
      {
        key: 'campaign-management',
        label: 'Campaign Management',
        icon: <CampaignManagementIcon />,
        href: 'campaign-management',
        enabled: true,
        active: true,
      },
    ],
  },
  {
    label: 'Sales CRM',
    items: [
      {
        key: 'crm-dashboard',
        label: 'CRM Dashboard',
        icon: <SIcon />,
        href: 'crm-dashboard',
        enabled: true,
        active: true,
      },
      {
        key: 'prospects',
        label: 'Prospects & Clients',
        icon: <ProspectIcon />,
        href: 'prospects',
        enabled: true,
        active: true,
      },
      {
        key: 'appointments',
        label: 'Appointments',
        icon: <AppointmentIcon />,
        href: 'appointments',
        enabled: true,
        active: true,
      },
      {
        key: 'targets',
        label: 'Sales Targets',
        icon: <TargetsIcon />,
        href: 'targets',
        enabled: true,
        active: true,
      },
      {
        key: 'settings',
        label: 'CRM Configuration',
        icon: <ProspectingIcon />,
        href: 'settings',
        enabled: true,
        active: true,
      },
    ],
  },
  {
    label: 'Transport',
    items: [
      {
        key: 'transport-dashboard',
        label: 'Transport Dashboard',
        icon: <SIcon />,
        href: 'transport-dashboard',
        enabled: true,
        active: true,
      },
      {
        key: 'fleet-management',
        label: 'Fleet Management',
        icon: <FleetIcon />,
        href: 'fleet-management',
        enabled: true,
        active: true,
      },
      {
        key: 'requests',
        label: 'Requests',
        icon: <RequestsIcon />,
        href: 'requests',
        enabled: true,
        active: true,
      },
      {
        key: 'transport-officers',
        label: 'Transport Officers',
        icon: <TransportOfficersIcon />,
        href: 'transport-officers',
        enabled: true,
        active: true,
      },
    ],
  },
  {
    label: 'Reports',
    items: [
      {
        key: 'analytics',
        label: 'Analytics',
        icon: <AnalyticsIcon />,
        href: 'analytics',
        enabled: true,
        active: true,
      },
      {
        key: 'reports',
        label: 'Reports',
        icon: <ReportsIcon />,
        href: 'reports',
        enabled: true,
        active: true,
      },
    ],
  },
  {
    label: 'Administration',
    items: [
      {
        key: 'user-management',
        label: 'User Management',
        icon: <UserManagementIcon />,
        href: 'user-management',
        enabled: true,
        active: true,
      },
    ],
  },
];

/**
 * The top-nav tabs. Each one owns the sidebar group whose label matches `groupLabel`; every other
 * group in MARKETING_NAV_GROUPS is a constant that always shows. `featureKey` is the tenant feature
 * switch (superadmin module configuration) that turns the whole tab, and its pages, on or off.
 */
export const MARKETING_TABS = [
  { key: 'campaign', label: 'Campaign', groupLabel: 'Campaign', featureKey: 'campaign' },
  { key: 'prospecting', label: 'Sales CRM', groupLabel: 'Sales CRM', featureKey: 'sales-crm' },
  { key: 'transport', label: 'Transport', groupLabel: 'Transport', featureKey: 'transport' },
] as const;

export type MarketingTabKey = (typeof MARKETING_TABS)[number]['key'];
