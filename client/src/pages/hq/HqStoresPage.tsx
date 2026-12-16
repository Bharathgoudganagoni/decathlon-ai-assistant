import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Edit3, ExternalLink, Plus } from 'lucide-react';
import { ColumnDef, DataTable } from '../../components/DataTable';
import { Modal } from '../../components/Modal';
import { EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '../../components/StateViews';
import { useToast } from '../../context/ToastContext';
import { apiRequest } from '../../lib/api';
import { StoreDto } from '../../types';

export function HqStoresPage() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<StoreDto | null>(null);
  const [form, setForm] = useState({
    name: '',
    slug: '',
    city: '',
    address: '',
    timezone: 'Asia/Kolkata'
  });

  const storesQuery = useQuery({
    queryKey: ['hq-stores'],
    queryFn: () => apiRequest<{ stores: StoreDto[] }>('/api/stores')
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ store: StoreDto }>('/api/stores', {
        method: 'POST',
        body: JSON.stringify(form)
      }),
    onSuccess: () => {
      showToast('Store created successfully', 'success');
      setShowCreate(false);
      setForm({ name: '', slug: '', city: '', address: '', timezone: 'Asia/Kolkata' });
      void queryClient.invalidateQueries({ queryKey: ['hq-stores'] });
      void queryClient.invalidateQueries({ queryKey: ['hq-analytics'] });
    },
    onError: (err: Error) => showToast(err.message, 'error')
  });

  const updateMutation = useMutation({
    mutationFn: (payload: { id: string; data: Record<string, unknown> }) =>
      apiRequest<{ store: StoreDto }>(`/api/stores/${payload.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload.data)
      }),
    onSuccess: () => {
      showToast('Store updated', 'success');
      setEditing(null);
      void queryClient.invalidateQueries({ queryKey: ['hq-stores'] });
      void queryClient.invalidateQueries({ queryKey: ['hq-analytics'] });
    },
    onError: (err: Error) => showToast(err.message, 'error')
  });

  const copyChatUrl = async (slug: string) => {
    const url = `${window.location.origin}/chat/${slug}`;
    await navigator.clipboard.writeText(url);
    showToast(`Copied ${url}`, 'success');
  };

  const stores = storesQuery.data?.stores ?? [];

  const columns: ColumnDef<StoreDto>[] = [
    {
      key: 'name',
      header: 'Store',
      render: (s) => (
        <div>
          <p className="font-medium text-slate-900">{s.name}</p>
          <p className="text-xs text-slate-500">{[s.address, s.city].filter(Boolean).join(', ') || 'No address'}</p>
        </div>
      )
    },
    {
      key: 'chatLink',
      header: 'Customer Chat Link',
      render: (s) => (
        <div className="flex items-center gap-2">
          <code className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
            /chat/{s.slug}
          </code>
          <button
            type="button"
            onClick={() => copyChatUrl(s.slug)}
            className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            title="Copy full chat URL"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <a
            href={`/chat/${s.slug}`}
            target="_blank"
            rel="noreferrer"
            className="rounded p-1 text-blue-600 hover:bg-blue-50"
            title="Open chat page"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      )
    },
    { key: 'tz', header: 'Timezone', render: (s) => <span className="text-xs">{s.timezone}</span> },
    {
      key: 'status',
      header: 'Status',
      render: (s) => (
        <StatusBadge label={s.isActive ? 'Active' : 'Inactive'} variant={s.isActive ? 'ACTIVE' : 'INACTIVE'} />
      )
    },
    {
      key: 'counts',
      header: 'Pending / Chats',
      render: (s) => (
        <span className="text-xs text-slate-600">
          {s.counts?.pendingQuestions ?? 0} pending · {s.counts?.conversations ?? 0} chats
        </span>
      )
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (s) => (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setEditing(s)}
            className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-600"
            title="Edit store"
          >
            <Edit3 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() =>
              updateMutation.mutate({ id: s.id, data: { isActive: !s.isActive } })
            }
            className="rounded-md px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            {s.isActive ? 'Deactivate' : 'Activate'}
          </button>
        </div>
      )
    }
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Retail Stores</h2>
          <p className="text-sm text-slate-500">
            Create retail stores, manage store details, and share each store's unique customer chat link.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" />
          Create Store
        </button>
      </div>

      {storesQuery.isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : storesQuery.isError ? (
        <ErrorState message={(storesQuery.error as Error).message} onRetry={() => storesQuery.refetch()} />
      ) : stores.length === 0 ? (
        <EmptyState title="No stores found" description="Create a retail store to get started." />
      ) : (
        <DataTable columns={columns} rows={stores} rowKey={(s) => s.id} />
      )}

      {/* Create Store Modal */}
      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="Create Retail Store">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-sm font-medium text-slate-700">Store Name</label>
            <input
              required
              value={form.name}
              onChange={(e) => {
                const name = e.target.value;
                const autoSlug = name
                  .toLowerCase()
                  .replace(/[^a-z0-9]+/g, '-')
                  .replace(/^-|-$/g, '');
                setForm((prev) => ({
                  ...prev,
                  name,
                  slug: prev.slug || autoSlug
                }));
              }}
              placeholder="e.g., Decathlon Bengaluru Indiranagar"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">URL Slug</label>
            <input
              required
              value={form.slug}
              onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase() })}
              placeholder="decathlon-indiranagar"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <p className="mt-1 text-xs text-slate-500">
              Customer URL: {window.location.origin}/chat/{form.slug || 'store-slug'}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-slate-700">City</label>
              <input
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                placeholder="Bengaluru"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Timezone (IANA)</label>
              <input
                required
                value={form.timezone}
                onChange={(e) => setForm({ ...form, timezone: e.target.value })}
                placeholder="Asia/Kolkata"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Address</label>
            <input
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              placeholder="100 Feet Road, Indiranagar"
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
              {createMutation.isPending ? 'Creating...' : 'Create Store'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Store Modal */}
      <Modal open={Boolean(editing)} onClose={() => setEditing(null)} title="Edit Store">
        {editing ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateMutation.mutate({
                id: editing.id,
                data: {
                  name: editing.name,
                  slug: editing.slug,
                  city: editing.city,
                  address: editing.address,
                  timezone: editing.timezone
                }
              });
            }}
            className="space-y-4"
          >
            <div>
              <label className="block text-sm font-medium text-slate-700">Store Name</label>
              <input
                required
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">URL Slug</label>
              <input
                required
                value={editing.slug}
                onChange={(e) => setEditing({ ...editing, slug: e.target.value.toLowerCase() })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-slate-700">City</label>
                <input
                  value={editing.city ?? ''}
                  onChange={(e) => setEditing({ ...editing, city: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">Timezone</label>
                <input
                  required
                  value={editing.timezone}
                  onChange={(e) => setEditing({ ...editing, timezone: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Address</label>
              <input
                value={editing.address ?? ''}
                onChange={(e) => setEditing({ ...editing, address: e.target.value })}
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
                {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
