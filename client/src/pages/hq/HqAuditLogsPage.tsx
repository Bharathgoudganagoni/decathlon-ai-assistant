import { useQuery } from '@tanstack/react-query';
import { ColumnDef, DataTable } from '../../components/DataTable';
import { EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '../../components/StateViews';
import { apiRequest } from '../../lib/api';

interface AuditLogRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  details: Record<string, unknown> | null;
  createdAt: string;
  store?: { name: string; slug: string };
  user?: { name: string; email: string; role: string } | null;
}

export function HqAuditLogsPage() {
  const query = useQuery({
    queryKey: ['hq-audit-logs'],
    queryFn: () => apiRequest<{ logs: AuditLogRow[] }>('/api/audit-logs?limit=100')
  });

  if (query.isLoading) return <LoadingSkeleton rows={6} />;
  if (query.isError) {
    return <ErrorState message={(query.error as Error).message} onRetry={() => query.refetch()} />;
  }

  const logs = query.data?.logs ?? [];
  const columns: ColumnDef<AuditLogRow>[] = [
    {
      key: 'time',
      header: 'Timestamp',
      render: (l) => (
        <span className="text-xs text-slate-600">{new Date(l.createdAt).toLocaleString()}</span>
      )
    },
    { key: 'action', header: 'Action', render: (l) => <StatusBadge label={l.action} /> },
    {
      key: 'entity',
      header: 'Entity',
      render: (l) => <span className="text-xs font-medium">{l.entityType}</span>
    },
    {
      key: 'actor',
      header: 'Actor',
      render: (l) =>
        l.user ? (
          <div className="text-xs">
            <p className="font-medium text-slate-900">{l.user.name}</p>
            <p className="text-slate-500">{l.user.email}</p>
          </div>
        ) : (
          <span className="text-xs text-slate-400">System</span>
        )
    },
    {
      key: 'store',
      header: 'Store Context',
      render: (l) => <span className="text-xs">{l.store?.name ?? '—'}</span>
    }
  ];

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-semibold text-slate-900">Platform Audit Logs</h2>
        <p className="text-sm text-slate-500">Security and administrative activity across Head Office and stores.</p>
      </div>
      {logs.length === 0 ? (
        <EmptyState title="No audit logs yet" description="Actions will appear here as users interact with the system." />
      ) : (
        <DataTable columns={columns} rows={logs} rowKey={(r) => r.id} />
      )}
    </div>
  );
}
