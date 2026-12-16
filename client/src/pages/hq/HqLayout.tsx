import { BookOpen, ClipboardList, LayoutDashboard, Store, Users } from 'lucide-react';
import { Outlet } from 'react-router-dom';
import { AppShell, NavItem } from '../../components/AppShell';

const HQ_NAV: NavItem[] = [
  { to: '/hq', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/hq/stores', label: 'Stores', icon: Store },
  { to: '/hq/managers', label: 'Store Managers', icon: Users },
  { to: '/hq/knowledge', label: 'Global Knowledge', icon: BookOpen },
  { to: '/hq/audit-logs', label: 'Audit Logs', icon: ClipboardList }
];

export function HqLayout() {
  return (
    <AppShell
      title="Head Office Control Center"
      subtitle="Global knowledge, store administration, and cross-store analytics"
      navItems={HQ_NAV}
    >
      <Outlet />
    </AppShell>
  );
}
