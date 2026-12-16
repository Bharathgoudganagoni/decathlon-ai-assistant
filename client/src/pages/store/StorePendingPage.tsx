import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookPlus, Mail, RefreshCw, Send } from 'lucide-react';
import { EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '../../components/StateViews';
import { useToast } from '../../context/ToastContext';
import { apiRequest } from '../../lib/api';

interface PendingItem {
  id: string;
  conversationId: string;
  question: string;
  questionType: 'GENERAL' | 'ORDER';
  orderNumber: string | null;
  status: 'PENDING' | 'ANSWERED' | 'CLOSED';
  managerAnswer: string | null;
  answeredAt: string | null;
  createdAt: string;
  customer: { id: string; name: string; email: string };
  emailLogs: Array<{
    id: string;
    status: 'PENDING' | 'SENT' | 'FAILED';
    recipientEmail: string;
    errorMessage: string | null;
    createdAt: string;
  }>;
}

export function StorePendingPage() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [statusFilter, setStatusFilter] = useState<'PENDING' | 'ANSWERED' | ''>('PENDING');
  const [draftAnswers, setDraftAnswers] = useState<Record<string, string>>({});

  const query = useQuery({
    queryKey: ['store-pending', statusFilter],
    queryFn: () =>
      apiRequest<{ pendingQuestions: PendingItem[] }>(
        `/api/pending${statusFilter ? `?status=${statusFilter}` : ''}`
      )
  });

  const answerMutation = useMutation({
    mutationFn: (payload: { id: string; answer: string }) =>
      apiRequest<{ emailLog: { status: string; errorMessage?: string | null } }>(
        `/api/pending/${payload.id}/answer`,
        {
          method: 'POST',
          body: JSON.stringify({ answer: payload.answer })
        }
      ),
    onSuccess: (res) => {
      if (res.emailLog.status === 'FAILED') {
        showToast(
          `Answer saved, but email failed: ${res.emailLog.errorMessage || 'Check email settings'}. You can retry sending.`,
          'error'
        );
      } else {
        showToast('Answer saved and customer email sent', 'success');
      }
      void queryClient.invalidateQueries({ queryKey: ['store-pending'] });
      void queryClient.invalidateQueries({ queryKey: ['store-analytics'] });
    },
    onError: (err: Error) => showToast(err.message, 'error')
  });

  const retryEmailMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ emailLog: { status: string; errorMessage?: string | null } }>(
        `/api/pending/${id}/retry-email`,
        { method: 'POST' }
      ),
    onSuccess: (res) => {
      if (res.emailLog.status === 'SENT') {
        showToast('Customer email sent on retry', 'success');
      } else {
        showToast(`Email retry failed: ${res.emailLog.errorMessage}`, 'error');
      }
      void queryClient.invalidateQueries({ queryKey: ['store-pending'] });
    },
    onError: (err: Error) => showToast(err.message, 'error')
  });

  const addKnowledgeMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/pending/${id}/add-to-knowledge`, {
        method: 'POST',
        body: JSON.stringify({})
      }),
    onSuccess: () => {
      showToast('Added answer to store knowledge base', 'success');
      void queryClient.invalidateQueries({ queryKey: ['knowledge'] });
      void queryClient.invalidateQueries({ queryKey: ['store-analytics'] });
    },
    onError: (err: Error) => showToast(err.message, 'error')
  });

  const items = query.data?.pendingQuestions ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Pending Questions</h2>
          <p className="text-sm text-slate-500">
            Oldest unanswered customer questions appear first. Replies are automatically emailed to
            customers.
          </p>
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'PENDING' | 'ANSWERED' | '')}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
        >
          <option value="PENDING">Pending only</option>
          <option value="ANSWERED">Answered only</option>
          <option value="">All</option>
        </select>
      </div>

      {query.isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : query.isError ? (
        <ErrorState message={(query.error as Error).message} onRetry={() => query.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          title="No questions in this view"
          description="When the AI lacks sufficient store knowledge or receives an order inquiry, it will queue it here."
        />
      ) : (
        <div className="space-y-4">
          {items.map((pq) => {
            const latestEmail = pq.emailLogs[0];
            const hasSentEmail = pq.emailLogs.some((l) => l.status === 'SENT');
            const draft = draftAnswers[pq.id] ?? '';

            return (
              <div
                key={pq.id}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">{pq.customer.name}</span>
                      <span className="text-xs text-slate-500">{pq.customer.email}</span>
                      <StatusBadge label={pq.questionType} />
                      <StatusBadge label={pq.status} />
                      {pq.orderNumber ? (
                        <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700">
                          Order #{pq.orderNumber}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-xs text-slate-400">
                      Asked on {new Date(pq.createdAt).toLocaleString()} · Conversation{' '}
                      <code>{pq.conversationId.slice(0, 8)}</code>
                    </p>
                  </div>

                  {latestEmail ? (
                    <div className="flex items-center gap-2 text-xs">
                      <Mail className="h-3.5 w-3.5 text-slate-400" />
                      <StatusBadge label={`Email ${latestEmail.status}`} variant={latestEmail.status} />
                    </div>
                  ) : null}
                </div>

                <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-sm text-slate-900">
                  {pq.question}
                </div>

                {pq.status === 'PENDING' ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!draft.trim()) return;
                      answerMutation.mutate({ id: pq.id, answer: draft });
                    }}
                    className="mt-4 space-y-3"
                  >
                    <textarea
                      rows={3}
                      required
                      value={draft}
                      onChange={(e) =>
                        setDraftAnswers((prev) => ({ ...prev, [pq.id]: e.target.value }))
                      }
                      placeholder="Write your reply to be emailed to the customer..."
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                    />
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={answerMutation.isPending || !draft.trim()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                      >
                        <Send className="h-4 w-4" />
                        Submit & Email Customer
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="mt-4 space-y-3">
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3.5 text-sm text-slate-800">
                      <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-emerald-700">
                        Manager Answer
                      </p>
                      {pq.managerAnswer}
                    </div>
                    {latestEmail?.errorMessage && !hasSentEmail ? (
                      <p className="text-xs text-red-600">
                        Last email error: {latestEmail.errorMessage}
                      </p>
                    ) : null}
                    <div className="flex flex-wrap justify-end gap-2">
                      {!hasSentEmail ? (
                        <button
                          type="button"
                          onClick={() => retryEmailMutation.mutate(pq.id)}
                          disabled={retryEmailMutation.isPending}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          Retry Email
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => addKnowledgeMutation.mutate(pq.id)}
                        disabled={addKnowledgeMutation.isPending}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100"
                      >
                        <BookPlus className="h-3.5 w-3.5" />
                        Add this answer to knowledge
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
