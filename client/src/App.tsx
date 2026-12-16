import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { LoadingSkeleton } from './components/StateViews';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { CustomerChatPage } from './pages/CustomerChatPage';
import { LoginPage } from './pages/LoginPage';
import { HqAuditLogsPage } from './pages/hq/HqAuditLogsPage';
import { HqDashboardPage } from './pages/hq/HqDashboardPage';
import { HqGlobalKnowledgePage } from './pages/hq/HqGlobalKnowledgePage';
import { HqLayout } from './pages/hq/HqLayout';
import { HqManagersPage } from './pages/hq/HqManagersPage';
import { HqStoresPage } from './pages/hq/HqStoresPage';
import { StoreConversationsPage } from './pages/store/StoreConversationsPage';
import { StoreDashboardPage } from './pages/store/StoreDashboardPage';
import { StoreFeedbackPage } from './pages/store/StoreFeedbackPage';
import { StoreKnowledgePage } from './pages/store/StoreKnowledgePage';
import { StoreLayout } from './pages/store/StoreLayout';
import { StoreLessonsPage } from './pages/store/StoreLessonsPage';
import { StorePendingPage } from './pages/store/StorePendingPage';
import { StoreSettingsPage } from './pages/store/StoreSettingsPage';
import { UserRole } from './types';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false
    }
  }
});

function ProtectedRoute({
  allowedRole,
  children
}: {
  allowedRole: UserRole;
  children: React.ReactNode;
}) {
  const { user, isLoading } = useAuth();
  if (isLoading) {
    return (
      <div className="mx-auto max-w-4xl p-8">
        <LoadingSkeleton rows={6} />
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (user.role !== allowedRole) {
    return <Navigate to={user.role === 'HQ_ADMIN' ? '/hq' : '/store'} replace />;
  }
  return <>{children}</>;
}

function RootRedirect() {
  const { user, isLoading } = useAuth();
  if (isLoading) {
    return (
      <div className="mx-auto max-w-xl p-8">
        <LoadingSkeleton rows={4} />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={user.role === 'HQ_ADMIN' ? '/hq' : '/store'} replace />;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/" element={<RootRedirect />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/chat/:slug" element={<CustomerChatPage />} />

              <Route
                path="/hq"
                element={
                  <ProtectedRoute allowedRole="HQ_ADMIN">
                    <HqLayout />
                  </ProtectedRoute>
                }
              >
                <Route index element={<HqDashboardPage />} />
                <Route path="stores" element={<HqStoresPage />} />
                <Route path="managers" element={<HqManagersPage />} />
                <Route path="knowledge" element={<HqGlobalKnowledgePage />} />
                <Route path="audit-logs" element={<HqAuditLogsPage />} />
              </Route>

              <Route
                path="/store"
                element={
                  <ProtectedRoute allowedRole="STORE_MANAGER">
                    <StoreLayout />
                  </ProtectedRoute>
                }
              >
                <Route index element={<StoreDashboardPage />} />
                <Route path="conversations" element={<StoreConversationsPage />} />
                <Route path="knowledge" element={<StoreKnowledgePage />} />
                <Route path="pending" element={<StorePendingPage />} />
                <Route path="feedback" element={<StoreFeedbackPage />} />
                <Route path="lessons" element={<StoreLessonsPage />} />
                <Route path="settings" element={<StoreSettingsPage />} />
              </Route>

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}

export default App;
