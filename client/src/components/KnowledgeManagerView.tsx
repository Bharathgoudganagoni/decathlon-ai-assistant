import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Edit3,
  Eye,
  FileSpreadsheet,
  FileText,
  FileUp,
  Plus,
  Search,
  Trash2
} from 'lucide-react';
import { ConfirmDialog } from './ConfirmDialog';
import { DataTable, ColumnDef } from './DataTable';
import { Modal } from './Modal';
import { EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from './StateViews';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../lib/api';
import { KnowledgeItemDto } from '../types';

export function KnowledgeManagerView({
  mode
}: {
  mode: 'HQ_GLOBAL' | 'STORE';
}) {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('');
  const [activeFilter, setActiveFilter] = useState<string>('');
  const [includeGlobal, setIncludeGlobal] = useState(false);

  const [showAddText, setShowAddText] = useState(false);
  const [showAddPdf, setShowAddPdf] = useState(false);
  const [showAddPrice, setShowAddPrice] = useState(false);
  const [editingItem, setEditingItem] = useState<KnowledgeItemDto | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<KnowledgeItemDto | null>(null);

  // Form states
  const [textTitle, setTextTitle] = useState('');
  const [textContent, setTextContent] = useState('');
  const [pdfTitle, setPdfTitle] = useState('');
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [priceTitle, setPriceTitle] = useState('');
  const [priceFile, setPriceFile] = useState<File | null>(null);
  const [manualPriceRows, setManualPriceRows] = useState<
    Array<{ productName: string; sku: string; price: string; currency: string }>
  >([{ productName: '', sku: '', price: '', currency: 'INR' }]);

  const queryParams = new URLSearchParams();
  if (typeFilter) queryParams.set('type', typeFilter);
  if (activeFilter) queryParams.set('isActive', activeFilter);
  if (search.trim()) queryParams.set('search', search.trim());
  if (mode === 'STORE' && includeGlobal) queryParams.set('includeGlobal', 'true');

  const listQuery = useQuery({
    queryKey: ['knowledge', mode, typeFilter, activeFilter, search, includeGlobal],
    queryFn: () =>
      apiRequest<{ items: KnowledgeItemDto[] }>(`/api/knowledge?${queryParams.toString()}`)
  });

  const detailQuery = useQuery({
    queryKey: ['knowledge-detail', detailId],
    enabled: Boolean(detailId),
    queryFn: () => apiRequest<{ item: KnowledgeItemDto }>(`/api/knowledge/${detailId}`)
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['knowledge'] });
    void queryClient.invalidateQueries({ queryKey: ['store-analytics'] });
  };

  const createTextMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ item: KnowledgeItemDto }>('/api/knowledge/text', {
        method: 'POST',
        body: JSON.stringify({ title: textTitle, content: textContent, isActive: true })
      }),
    onSuccess: () => {
      showToast('Text knowledge saved and indexed', 'success');
      setShowAddText(false);
      setTextTitle('');
      setTextContent('');
      invalidateAll();
    },
    onError: (err: Error) => showToast(err.message, 'error')
  });

  const uploadPdfMutation = useMutation({
    mutationFn: () => {
      if (!pdfFile) throw new Error('Select a PDF file');
      const fd = new FormData();
      fd.append('title', pdfTitle || pdfFile.name.replace(/\.pdf$/i, ''));
      fd.append('file', pdfFile);
      return apiRequest<{ item: KnowledgeItemDto }>('/api/knowledge/pdf', {
        method: 'POST',
        isFormData: true,
        body: fd
      });
    },
    onSuccess: () => {
      showToast('PDF extracted, chunked, and embedded', 'success');
      setShowAddPdf(false);
      setPdfTitle('');
      setPdfFile(null);
      invalidateAll();
    },
    onError: (err: Error) => {
      showToast(err.message, 'error');
      invalidateAll();
    }
  });

  const uploadPriceMutation = useMutation({
    mutationFn: () => {
      if (priceFile) {
        const fd = new FormData();
        fd.append('title', priceTitle || priceFile.name.replace(/\.(csv|json)$/i, ''));
        fd.append('file', priceFile);
        return apiRequest<{ item: KnowledgeItemDto }>('/api/knowledge/price-list', {
          method: 'POST',
          isFormData: true,
          body: fd
        });
      }
      const entries = manualPriceRows
        .filter((r) => r.productName.trim() && r.price.trim())
        .map((r) => ({
          productName: r.productName.trim(),
          sku: r.sku.trim() || null,
          price: Number(r.price),
          currency: r.currency.trim().toUpperCase() || 'INR'
        }));
      return apiRequest<{ item: KnowledgeItemDto }>('/api/knowledge/price-list', {
        method: 'POST',
        body: JSON.stringify({
          title: priceTitle || 'Store Price List',
          entries
        })
      });
    },
    onSuccess: () => {
      showToast('Price list saved and indexed', 'success');
      setShowAddPrice(false);
      setPriceTitle('');
      setPriceFile(null);
      setManualPriceRows([{ productName: '', sku: '', price: '', currency: 'INR' }]);
      invalidateAll();
    },
    onError: (err: Error) => showToast(err.message, 'error')
  });

  const updateMutation = useMutation({
    mutationFn: (payload: { id: string; title?: string; content?: string; isActive?: boolean }) =>
      apiRequest<{ item: KnowledgeItemDto }>(`/api/knowledge/${payload.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...(payload.title !== undefined ? { title: payload.title } : {}),
          ...(payload.content !== undefined ? { content: payload.content } : {}),
          ...(payload.isActive !== undefined ? { isActive: payload.isActive } : {})
        })
      }),
    onSuccess: () => {
      showToast('Knowledge item updated', 'success');
      setEditingItem(null);
      invalidateAll();
    },
    onError: (err: Error) => showToast(err.message, 'error')
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/knowledge/${id}`, {
        method: 'DELETE'
      }),
    onSuccess: () => {
      showToast('Knowledge item deleted', 'success');
      setDeleteTarget(null);
      invalidateAll();
    },
    onError: (err: Error) => showToast(err.message, 'error')
  });

  const items = listQuery.data?.items ?? [];

  const columns: ColumnDef<KnowledgeItemDto>[] = [
    {
      key: 'title',
      header: 'Title',
      render: (item) => (
        <div>
          <p className="font-medium text-slate-900">{item.title}</p>
          {item.originalFilename ? (
            <p className="text-xs text-slate-500">{item.originalFilename}</p>
          ) : null}
          {item.processingError ? (
            <p className="mt-0.5 text-xs text-red-600">{item.processingError}</p>
          ) : null}
        </div>
      )
    },
    {
      key: 'type',
      header: 'Type',
      render: (item) => <StatusBadge label={item.type} />
    },
    {
      key: 'scope',
      header: 'Scope',
      render: (item) => <StatusBadge label={item.scope} />
    },
    {
      key: 'processing',
      header: 'Processing',
      render: (item) => <StatusBadge label={item.processingStatus} />
    },
    {
      key: 'status',
      header: 'Status',
      render: (item) => (
        <StatusBadge label={item.isActive ? 'Active' : 'Inactive'} variant={item.isActive ? 'ACTIVE' : 'INACTIVE'} />
      )
    },
    {
      key: 'counts',
      header: 'Indexed',
      render: (item) => (
        <span className="text-xs text-slate-600">
          {item._count?.chunks ?? 0} chunks
          {item.type === 'PRICE_LIST' ? ` · ${item._count?.priceListEntries ?? 0} prices` : ''}
        </span>
      )
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (item) => {
        const readOnly = mode === 'STORE' && item.scope === 'GLOBAL';
        return (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setDetailId(item.id)}
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              title="View details"
            >
              <Eye className="h-4 w-4" />
            </button>
            {!readOnly ? (
              <>
                <button
                  type="button"
                  onClick={() => setEditingItem(item)}
                  className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-600"
                  title="Edit"
                >
                  <Edit3 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => updateMutation.mutate({ id: item.id, isActive: !item.isActive })}
                  className="rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
                >
                  {item.isActive ? 'Disable' : 'Enable'}
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(item)}
                  className="rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"
                  title="Delete"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </>
            ) : (
              <span className="text-xs text-slate-400">HQ Read-only</span>
            )}
          </div>
        );
      }
    }
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            {mode === 'HQ_GLOBAL' ? 'Global Head Office Knowledge' : 'Store Knowledge Base'}
          </h2>
          <p className="text-sm text-slate-500">
            {mode === 'HQ_GLOBAL'
              ? 'Published global policies and catalogs are available to all stores (store knowledge overrides global).'
              : 'Add store-specific FAQs, PDFs, and price lists. Store knowledge takes priority over global knowledge.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowAddText(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            <FileText className="h-4 w-4" />
            Add Text
          </button>
          <button
            type="button"
            onClick={() => setShowAddPdf(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <FileUp className="h-4 w-4" />
            Upload PDF
          </button>
          <button
            type="button"
            onClick={() => setShowAddPrice(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Add Price List
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by title or content..."
            className="w-full rounded-lg border border-slate-300 py-1.5 pl-9 pr-3 text-sm focus:border-blue-500 focus:outline-none"
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
        >
          <option value="">All types</option>
          <option value="TEXT">Text</option>
          <option value="PDF">PDF</option>
          <option value="PRICE_LIST">Price List</option>
        </select>
        <select
          value={activeFilter}
          onChange={(e) => setActiveFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
        >
          <option value="">All statuses</option>
          <option value="true">Active only</option>
          <option value="false">Inactive only</option>
        </select>
        {mode === 'STORE' ? (
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={includeGlobal}
              onChange={(e) => setIncludeGlobal(e.target.checked)}
              className="rounded border-slate-300 text-blue-600"
            />
            Show Global HQ items
          </label>
        ) : null}
      </div>

      {listQuery.isLoading ? (
        <LoadingSkeleton rows={5} />
      ) : listQuery.isError ? (
        <ErrorState message={(listQuery.error as Error).message} onRetry={() => listQuery.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          title="No knowledge items found"
          description="Add text policies, upload PDF product manuals, or import price lists so the AI assistant can answer customer questions accurately."
        />
      ) : (
        <DataTable columns={columns} rows={items} rowKey={(r) => r.id} />
      )}

      {/* Add Text Modal */}
      <Modal
        open={showAddText}
        onClose={() => setShowAddText(false)}
        title="Add Text Knowledge"
        description="Store policies, store services, warranty notes, or product guidance."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createTextMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-sm font-medium text-slate-700">Title</label>
            <input
              required
              minLength={2}
              value={textTitle}
              onChange={(e) => setTextTitle(e.target.value)}
              placeholder="e.g., Cycle Workshop Servicing Policy"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Content</label>
            <textarea
              required
              minLength={5}
              rows={6}
              value={textContent}
              onChange={(e) => setTextContent(e.target.value)}
              placeholder="Write clear, factual information..."
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddText(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={createTextMutation.isPending}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {createTextMutation.isPending ? 'Saving...' : 'Save & Embed'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Upload PDF Modal */}
      <Modal
        open={showAddPdf}
        onClose={() => setShowAddPdf(false)}
        title="Upload PDF Document"
        description="Extracts text, stores the original PDF binary, and indexes vector chunks."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            uploadPdfMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-sm font-medium text-slate-700">Document Title</label>
            <input
              value={pdfTitle}
              onChange={(e) => setPdfTitle(e.target.value)}
              placeholder="Optional (defaults to filename)"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">PDF File</label>
            <input
              type="file"
              accept=".pdf,application/pdf"
              required
              onChange={(e) => setPdfFile(e.target.files?.[0] ?? null)}
              className="mt-1 block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-3 file:py-2 file:text-sm file:font-medium file:text-blue-700 hover:file:bg-blue-100"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddPdf(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={uploadPdfMutation.isPending || !pdfFile}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {uploadPdfMutation.isPending ? 'Processing PDF...' : 'Upload & Process'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Add Price List Modal */}
      <Modal
        open={showAddPrice}
        onClose={() => setShowAddPrice(false)}
        title="Add Price List"
        description="Upload a CSV/JSON price list (columns: product_name, sku, price, currency, valid_from, valid_until) or enter rows manually."
        maxWidthClass="max-w-2xl"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            uploadPriceMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-sm font-medium text-slate-700">Price List Title</label>
            <input
              required
              value={priceTitle}
              onChange={(e) => setPriceTitle(e.target.value)}
              placeholder="e.g., Winter Trekking & Camping Price List"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <label className="block text-sm font-medium text-slate-700">
              Option A: Upload CSV or JSON File
            </label>
            <input
              type="file"
              accept=".csv,.json,text/csv,application/json"
              onChange={(e) => setPriceFile(e.target.files?.[0] ?? null)}
              className="mt-2 block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-blue-700"
            />
            {priceFile ? (
              <p className="mt-1 text-xs text-emerald-700">
                <CheckCircle2 className="mr-1 inline h-3.5 w-3.5" />
                Selected: {priceFile.name}
              </p>
            ) : null}
          </div>

          {!priceFile ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-sm font-medium text-slate-700">
                  Option B: Manual Entries
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setManualPriceRows((prev) => [
                      ...prev,
                      { productName: '', sku: '', price: '', currency: 'INR' }
                    ])
                  }
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700"
                >
                  <Plus className="h-3.5 w-3.5" /> Add row
                </button>
              </div>
              {manualPriceRows.map((row, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2">
                  <input
                    placeholder="Product name"
                    value={row.productName}
                    onChange={(e) => {
                      const next = [...manualPriceRows];
                      next[idx].productName = e.target.value;
                      setManualPriceRows(next);
                    }}
                    className="col-span-5 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                  />
                  <input
                    placeholder="SKU"
                    value={row.sku}
                    onChange={(e) => {
                      const next = [...manualPriceRows];
                      next[idx].sku = e.target.value;
                      setManualPriceRows(next);
                    }}
                    className="col-span-3 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                  />
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Price"
                    value={row.price}
                    onChange={(e) => {
                      const next = [...manualPriceRows];
                      next[idx].price = e.target.value;
                      setManualPriceRows(next);
                    }}
                    className="col-span-2 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                  />
                  <input
                    placeholder="INR"
                    maxLength={3}
                    value={row.currency}
                    onChange={(e) => {
                      const next = [...manualPriceRows];
                      next[idx].currency = e.target.value.toUpperCase();
                      setManualPriceRows(next);
                    }}
                    className="col-span-2 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm uppercase"
                  />
                </div>
              ))}
            </div>
          ) : null}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddPrice(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={uploadPriceMutation.isPending}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {uploadPriceMutation.isPending ? 'Saving...' : 'Save Price List'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Modal */}
      <Modal
        open={Boolean(editingItem)}
        onClose={() => setEditingItem(null)}
        title="Edit Knowledge Item"
      >
        {editingItem ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateMutation.mutate({
                id: editingItem.id,
                title: editingItem.title,
                ...(editingItem.type === 'TEXT' && editingItem.content
                  ? { content: editingItem.content }
                  : {}),
                isActive: editingItem.isActive
              });
            }}
            className="space-y-4"
          >
            <div>
              <label className="block text-sm font-medium text-slate-700">Title</label>
              <input
                required
                value={editingItem.title}
                onChange={(e) => setEditingItem({ ...editingItem, title: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            {editingItem.type === 'TEXT' ? (
              <div>
                <label className="block text-sm font-medium text-slate-700">Content</label>
                <textarea
                  rows={6}
                  required
                  value={editingItem.content ?? ''}
                  onChange={(e) => setEditingItem({ ...editingItem, content: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            ) : null}
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={editingItem.isActive}
                onChange={(e) => setEditingItem({ ...editingItem, isActive: e.target.checked })}
              />
              Active for AI retrieval
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingItem(null)}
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

      {/* Detail Modal */}
      <Modal
        open={Boolean(detailId)}
        onClose={() => setDetailId(null)}
        title={detailQuery.data?.item.title ?? 'Knowledge Details'}
        maxWidthClass="max-w-2xl"
      >
        {detailQuery.isLoading ? (
          <LoadingSkeleton rows={3} />
        ) : detailQuery.data?.item ? (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap gap-2">
              <StatusBadge label={detailQuery.data.item.type} />
              <StatusBadge label={detailQuery.data.item.scope} />
              <StatusBadge label={detailQuery.data.item.processingStatus} />
            </div>
            {detailQuery.data.item.content ? (
              <div>
                <p className="font-medium text-slate-700">Extracted / Stored Content</p>
                <pre className="mt-1 max-h-60 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                  {detailQuery.data.item.content}
                </pre>
              </div>
            ) : null}
            {detailQuery.data.item.priceListEntries &&
            detailQuery.data.item.priceListEntries.length > 0 ? (
              <div>
                <p className="mb-1.5 font-medium text-slate-700">
                  Structured Price Entries ({detailQuery.data.item.priceListEntries.length})
                </p>
                <div className="max-h-60 overflow-y-auto rounded-lg border border-slate-200">
                  <table className="min-w-full divide-y divide-slate-200 text-xs">
                    <thead className="bg-slate-50">
                      <tr>
                        <th className="px-3 py-2 text-left">Product</th>
                        <th className="px-3 py-2 text-left">SKU</th>
                        <th className="px-3 py-2 text-left">Price</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {detailQuery.data.item.priceListEntries.map((p) => (
                        <tr key={p.id}>
                          <td className="px-3 py-2 font-medium">{p.productName}</td>
                          <td className="px-3 py-2 text-slate-500">{p.sku || '—'}</td>
                          <td className="px-3 py-2">
                            {p.currency} {p.price}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
        title="Delete Knowledge Item"
        message={`Are you sure you want to delete "${deleteTarget?.title}"? All associated vector chunks and price entries will be permanently removed.`}
        confirmLabel="Delete"
        destructive
        isPending={deleteMutation.isPending}
      />
    </div>
  );
}
