import { useQuery } from '@tanstack/react-query';
import {
  BookOpen,
  GraduationCap,
  HelpCircle,
  LayoutDashboard,
  MessageSquare,
  Settings,
  ThumbsUp
} from 'lucide-react';
import { Outlet } from 'react-router-dom';
import { AppShell, NavItem } from '../../components/AppShell';
import { useAuth } from '../../context/AuthContext';
import { apiRequest } from '../../lib/api';

export function StoreLayout() {
  const { user } = useAuth();
  const analyticsQuery = useQuery({
    queryKey: ['store-analytics'],
    queryFn: () =>
      apiRequest<{ summary: { pendingQuestions: number } }>('/api/analytics/store')
  });

  const pendingCount = analyticsQuery.data?.summary.pendingQuestions ?? 0;

  const navItems: NavItem[] = [
    { to: '/store', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/store/conversations', label: 'Customer Conversations', icon: MessageSquare },
    { to: '/store/knowledge', label: 'Knowledge Base', icon: BookOpen },
    {
      to: '/store/pending',
      label: 'Pending Questions',
      icon: HelpCircle,
      badge: pendingCount
    },
    { to: '/store/feedback', label: 'Feedback', icon: ThumbsUp },
    { to: '/store/lessons', label: 'Lessons', icon: GraduationCap },
    { to: '/store/settings', label: 'Store Settings', icon: Settings }
  ];

  return (
    <AppShell
      title={user?.store.name ?? 'Store Portal'}
      subtitle={`Store Manager Portal · /chat/${user?.store.slug ?? ''}`}
      navItems={navItems}
    >
      <Outlet />
    </AppShell>
  );
}
