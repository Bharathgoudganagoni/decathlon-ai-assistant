import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Edit3, UserPlus } from 'lucide-react';
import { ColumnDef, DataTable } from '../../components/DataTable';
import { Modal } from '../../components/Modal';
import { EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '../../components/StateViews';
import { useToast } from '../../context/ToastContext';
import { apiRequest } from '../../lib/api';
import { StoreDto } from '../../types';

interface ManagerDto {
  id: string;
  storeId: string;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  createdAt: string;
  store?: { id: string; name: string; slug: string };
}

export function HqManagersPage() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<ManagerDto | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [form, setForm] = useState({ storeId: '', name: '', email: '', password: '' });

  const managersQuery = useQuery({
    queryKey: ['hq-managers'],
    queryFn: () => apiRequest<{ users: ManagerDto[] }>('/api/users')
  });

  const storesQuery = useQuery({
    queryKey: ['hq-stores'],
    queryFn: () => apiRequest<{ stores: StoreDto[] }>('/api/stores')
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ user: ManagerDto }>('/api/users', {
        method: 'POST',
        body: JSON.stringify(form)
      }),
    onSuccess: () => {
      showToast('Store manager created', 'success');
      setShowCreate(false);
      setForm({ storeId: '', name: '', email: '', password: '' });
      void queryClient.invalidateQueries({ queryKey: ['hq-managers'] });
    },
    onError: (err: Error) => showToast(err.message, 'error')
  });

  const updateMutation = useMutation({
    mutationFn: (payload: { id: string; data: Record<string, unknown> }) =>
      apiRequest<{ user: ManagerDto }>(`/api/users/${payload.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload.data)
      }),
    onSuccess: () => {
      showToast('Store manager updated', 'success');
      setEditing(null);
      setNewPassword('');
      void queryClient.invalidateQueries({ queryKey: ['hq-managers'] });
    },
    onError: (err: Error) => showToast(err.message, 'error')
  });

  const managers = managersQuery.data?.users ?? [];
  const rawStores = storesQuery.data?.stores ?? [];
  const stores = [...rawStores]
    .filter((s) => !s.isSystemRecord)
    .sort((a, b) => Number(b.isActive) - Number(a.isActive));
  const defaultStoreId = stores.find((s) => s.isActive)?.id ?? stores[0]?.id ?? '';

  const columns: ColumnDef<ManagerDto>[] = [
    {
      key: 'name',
      header: 'Manager',
      render: (m) => (
        <div>
          <p className="font-medium text-slate-900">{m.name}</p>
          <p className="text-xs text-slate-500">{m.email}</p>
        </div>
      )
    },
    {
      key: 'store',
      header: 'Assigned Store',
      render: (m) => (
        <div>
          <p className="font-medium text-slate-800">{m.store?.name ?? '—'}</p>
          <p className="text-xs text-slate-500">/{m.store?.slug}</p>
        </div>
      )
    },
    {
      key: 'status',
      header: 'Status',
      render: (m) => (
        <StatusBadge label={m.isActive ? 'Active' : 'Inactive'} variant={m.isActive ? 'ACTIVE' : 'INACTIVE'} />
      )
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (m) => (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setNewPassword('');
              setEditing(m);
            }}
            className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-600"
            title="Edit manager"
          >
            <Edit3 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => updateMutation.mutate({ id: m.id, data: { isActive: !m.isActive } })}
            className="rounded-md px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            {m.isActive ? 'Deactivate' : 'Activate'}
          </button>
        </div>
      )
    }
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Store Managers</h2>
          <p className="text-sm text-slate-500">
            Provision and manage store-scoped login accounts for each retail location.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (storesQuery.isError) {
              void storesQuery.refetch();
            }
            setForm((prev) => ({ ...prev, storeId: prev.storeId || defaultStoreId }));
            setShowCreate(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          <UserPlus className="h-4 w-4" />
          Add Manager
        </button>
      </div>

      {managersQuery.isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : managersQuery.isError ? (
        <ErrorState message={(managersQuery.error as Error).message} onRetry={() => managersQuery.refetch()} />
      ) : managers.length === 0 ? (
        <EmptyState
          title="No store managers yet"
          description="Create a manager account and assign it to a retail store."
        />
      ) : (
        <DataTable columns={columns} rows={managers} rowKey={(m) => m.id} />
      )}

      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="Create Store Manager">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label htmlFor="create-manager-store" className="block text-sm font-medium text-slate-700">
              Assigned Store
            </label>
            <select
              id="create-manager-store"
              required
              disabled={storesQuery.isLoading || storesQuery.isError || stores.length === 0}
              value={form.storeId}
              onChange={(e) => setForm({ ...form, storeId: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-100 disabled:text-slate-500"
            >
              <option value="">
                {storesQuery.isLoading
                  ? 'Loading stores...'
                  : storesQuery.isError
                    ? 'Failed to load stores'
                    : stores.length === 0
                      ? 'No retail stores available'
                      : 'Select store...'}
              </option>
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.slug}){s.isActive ? '' : ' (Inactive)'}
                </option>
              ))}
            </select>
            {storesQuery.isError ? (
              <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                <span>Failed to load stores: {(storesQuery.error as Error).message}</span>
                <button
                  type="button"
                  onClick={() => void storesQuery.refetch()}
                  className="shrink-0 font-semibold underline hover:text-red-900"
                >
                  Retry
                </button>
              </div>
            ) : !storesQuery.isLoading && stores.length === 0 ? (
              <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                No retail stores available yet. Store managers cannot be assigned to Head Office—please{' '}
                <a href="/hq/stores" className="font-semibold underline hover:text-amber-950">
                  create a retail store
                </a>{' '}
                first.
              </div>
            ) : null}
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Full Name</label>
            <input
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Email</label>
            <input
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Password (min 8 chars)</label>
            <input
              type="password"
              required
              minLength={8}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={createMutation.isPending}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
            >
              {createMutation.isPending ? 'Creating...' : 'Create Manager'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(editing)} onClose={() => setEditing(null)} title="Edit Store Manager">
        {editing ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateMutation.mutate({
                id: editing.id,
                data: {
                  name: editing.name,
                  email: editing.email,
                  storeId: editing.storeId,
                  ...(newPassword.trim().length >= 8 ? { password: newPassword.trim() } : {})
                }
              });
            }}
            className="space-y-4"
          >
            <div>
              <label className="block text-sm font-medium text-slate-700">Assigned Store</label>
              <select
                value={editing.storeId}
                onChange={(e) => setEditing({ ...editing, storeId: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Name</label>
              <input
                required
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Email</label>
              <input
                type="email"
                required
                value={editing.email}
                onChange={(e) => setEditing({ ...editing, email: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">
                Reset Password (optional)
              </label>
              <input
                type="password"
                minLength={8}
                placeholder="Leave blank to keep existing password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={updateMutation.isPending}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
              >
                Save Changes
              </button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
