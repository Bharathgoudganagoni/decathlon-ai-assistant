import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Edit3, Play, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Modal } from '../../components/Modal';
import { EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '../../components/StateViews';
import { useToast } from '../../context/ToastContext';
import { apiRequest } from '../../lib/api';

interface LessonRow {
  id: string;
  question: string;
  correctedAnswer: string;
  isActive: boolean;
  createdAt: string;
  sourceFeedback?: {
    message?: { content: string };
  };
}

interface RetestResult {
  lessonId: string;
  question: string;
  previousAiAnswer: string;
  correctedLessonAnswer: string;
  updatedAnswer: string;
  canAnswer: boolean;
}

export function StoreLessonsPage() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const [editing, setEditing] = useState<LessonRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<LessonRow | null>(null);
  const [retestResult, setRetestResult] = useState<RetestResult | null>(null);

  const query = useQuery({
    queryKey: ['store-lessons'],
    queryFn: () => apiRequest<{ lessons: LessonRow[] }>('/api/lessons')
  });

  const updateMutation = useMutation({
    mutationFn: (payload: {
      id: string;
      question?: string;
      correctedAnswer?: string;
      isActive?: boolean;
    }) =>
      apiRequest(`/api/lessons/${payload.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...(payload.question !== undefined ? { question: payload.question } : {}),
          ...(payload.correctedAnswer !== undefined
            ? { correctedAnswer: payload.correctedAnswer }
            : {}),
          ...(payload.isActive !== undefined ? { isActive: payload.isActive } : {})
        })
      }),
    onSuccess: () => {
      showToast('Lesson updated', 'success');
      setEditing(null);
      void queryClient.invalidateQueries({ queryKey: ['store-lessons'] });
      void queryClient.invalidateQueries({ queryKey: ['store-analytics'] });
    },
    onError: (err: Error) => showToast(err.message, 'error')
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/lessons/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      showToast('Lesson deleted', 'success');
      setDeleteTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['store-lessons'] });
      void queryClient.invalidateQueries({ queryKey: ['store-analytics'] });
    },
    onError: (err: Error) => showToast(err.message, 'error')
  });

  const retestMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest<RetestResult>(`/api/lessons/${id}/retest`, { method: 'POST' }),
    onSuccess: (res) => setRetestResult(res),
    onError: (err: Error) => showToast(err.message, 'error')
  });

  const lessons = query.data?.lessons ?? [];

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-base font-semibold text-slate-900">Store-Specific Lessons</h2>
        <p className="text-sm text-slate-500">
          Active lessons are retrieved first for this store only and are never shared with other
          stores.
        </p>
      </div>

      {query.isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : query.isError ? (
        <ErrorState message={(query.error as Error).message} onRetry={() => query.refetch()} />
      ) : lessons.length === 0 ? (
        <EmptyState
          title="No store lessons yet"
          description="Mark an AI answer as Bad in Feedback and provide a correction to create a store lesson."
        />
      ) : (
        <div className="space-y-4">
          {lessons.map((l) => (
            <div key={l.id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <StatusBadge
                    label={l.isActive ? 'Active' : 'Inactive'}
                    variant={l.isActive ? 'ACTIVE' : 'INACTIVE'}
                  />
                  <span className="text-xs text-slate-400">
                    {new Date(l.createdAt).toLocaleString()}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => retestMutation.mutate(l.id)}
                    disabled={retestMutation.isPending}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Ask this question again
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing(l)}
                    className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-600"
                    title="Edit lesson"
                  >
                    <Edit3 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => updateMutation.mutate({ id: l.id, isActive: !l.isActive })}
                    className="rounded-md px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    {l.isActive ? 'Deactivate' : 'Activate'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(l)}
                    className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"
                    title="Delete lesson"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <p className="mt-3 text-sm font-semibold text-slate-900">Question: {l.question}</p>
              <div className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 text-sm text-emerald-950">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
                  Corrected Answer
                </span>
                {l.correctedAnswer}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Edit Modal */}
      <Modal open={Boolean(editing)} onClose={() => setEditing(null)} title="Edit Store Lesson">
        {editing ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateMutation.mutate({
                id: editing.id,
                question: editing.question,
                correctedAnswer: editing.correctedAnswer,
                isActive: editing.isActive
              });
            }}
            className="space-y-4"
          >
            <div>
              <label className="block text-sm font-medium text-slate-700">Customer Question</label>
              <input
                required
                value={editing.question}
                onChange={(e) => setEditing({ ...editing, question: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Corrected Answer</label>
              <textarea
                rows={4}
                required
                value={editing.correctedAnswer}
                onChange={(e) => setEditing({ ...editing, correctedAnswer: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={editing.isActive}
                onChange={(e) => setEditing({ ...editing, isActive: e.target.checked })}
              />
              Lesson Active
            </label>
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
                Save Lesson
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      {/* Ask This Question Again Comparison Modal */}
      <Modal
        open={Boolean(retestResult)}
        onClose={() => setRetestResult(null)}
        title="Ask This Question Again — Comparison"
        maxWidthClass="max-w-2xl"
      >
        {retestResult ? (
          <div className="space-y-4 text-sm">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="text-xs font-semibold uppercase text-slate-500">Customer Question</p>
              <p className="mt-1 font-medium text-slate-900">{retestResult.question}</p>
            </div>
            <div className="rounded-lg border border-red-200 bg-red-50/50 p-3">
              <p className="text-xs font-semibold uppercase text-red-700">Previous AI Answer</p>
              <p className="mt-1 text-red-900 whitespace-pre-wrap">
                {retestResult.previousAiAnswer}
              </p>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3">
              <p className="text-xs font-semibold uppercase text-emerald-700">
                Corrected Lesson Answer
              </p>
              <p className="mt-1 text-emerald-950 whitespace-pre-wrap">
                {retestResult.correctedLessonAnswer}
              </p>
            </div>
            <div className="rounded-lg border border-blue-200 bg-blue-50/60 p-3">
              <p className="text-xs font-semibold uppercase text-blue-700">
                Updated Answer After Retrieval
              </p>
              <p className="mt-1 text-slate-900 whitespace-pre-wrap">
                {retestResult.updatedAnswer}
              </p>
            </div>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
        title="Delete Store Lesson"
        message="Are you sure you want to delete this lesson? Future customer chats will no longer use it."
        confirmLabel="Delete"
        destructive
        isPending={deleteMutation.isPending}
      />
    </div>
  );
}
