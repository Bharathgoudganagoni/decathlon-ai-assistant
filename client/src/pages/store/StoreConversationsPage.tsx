import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageSquare, ThumbsDown, ThumbsUp } from 'lucide-react';
import { Modal } from '../../components/Modal';
import { EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '../../components/StateViews';
import { useToast } from '../../context/ToastContext';
import { apiRequest } from '../../lib/api';

interface ConversationListItem {
  id: string;
  status: 'OPEN' | 'CLOSED';
  createdAt: string;
  updatedAt: string;
  customer: { id: string; name: string; email: string };
  messages: Array<{ content: string; senderType: string; createdAt: string }>;
  _count: { messages: number; pendingQuestions: number };
}

interface ConversationDetail {
  id: string;
  status: 'OPEN' | 'CLOSED';
  customer: { id: string; name: string; email: string };
  messages: Array<{
    id: string;
    senderType: 'CUSTOMER' | 'AI' | 'MANAGER';
    content: string;
    createdAt: string;
    answerFeedback: Array<{ id: string; rating: 'GOOD' | 'BAD'; correction: string | null }>;
  }>;
}

export function StoreConversationsPage() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [badTargetMsgId, setBadTargetMsgId] = useState<string | null>(null);
  const [correction, setCorrection] = useState('');
  const [createLesson, setCreateLesson] = useState(true);

  const listQuery = useQuery({
    queryKey: ['store-conversations'],
    queryFn: () =>
      apiRequest<{ conversations: ConversationListItem[] }>('/api/conversations')
  });

  const detailQuery = useQuery({
    queryKey: ['store-conversation', selectedId],
    enabled: Boolean(selectedId),
    queryFn: () =>
      apiRequest<{ conversation: ConversationDetail }>(`/api/conversations/${selectedId}`)
  });

  const feedbackMutation = useMutation({
    mutationFn: (payload: {
      messageId: string;
      rating: 'GOOD' | 'BAD';
      correction?: string;
      createLesson?: boolean;
    }) =>
      apiRequest('/api/feedback', {
        method: 'POST',
        body: JSON.stringify(payload)
      }),
    onSuccess: (_res, vars) => {
      showToast(
        vars.rating === 'GOOD'
          ? 'Marked as Good response'
          : vars.createLesson
            ? 'Marked Bad and saved store lesson'
            : 'Marked Bad feedback',
        'success'
      );
      setBadTargetMsgId(null);
      setCorrection('');
      void queryClient.invalidateQueries({ queryKey: ['store-conversation', selectedId] });
      void queryClient.invalidateQueries({ queryKey: ['store-analytics'] });
      void queryClient.invalidateQueries({ queryKey: ['store-feedback'] });
      void queryClient.invalidateQueries({ queryKey: ['store-lessons'] });
    },
    onError: (err: Error) => showToast(err.message, 'error')
  });

  const statusMutation = useMutation({
    mutationFn: (payload: { id: string; status: 'OPEN' | 'CLOSED' }) =>
      apiRequest(`/api/conversations/${payload.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: payload.status })
      }),
    onSuccess: () => {
      showToast('Conversation status updated', 'success');
      void queryClient.invalidateQueries({ queryKey: ['store-conversations'] });
      void queryClient.invalidateQueries({ queryKey: ['store-conversation', selectedId] });
    }
  });

  if (listQuery.isLoading) return <LoadingSkeleton rows={5} />;
  if (listQuery.isError) {
    return <ErrorState message={(listQuery.error as Error).message} onRetry={() => listQuery.refetch()} />;
  }

  const conversations = listQuery.data?.conversations ?? [];

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left list */}
      <div className="space-y-3 lg:col-span-5">
        <h2 className="text-base font-semibold text-slate-900">Customer Conversations</h2>
        {conversations.length === 0 ? (
          <EmptyState
            title="No conversations yet"
            description="Customer chats started from your store's chat link will appear here."
          />
        ) : (
          <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            {conversations.map((c) => {
              const lastMsg = c.messages[0];
              const isSelected = c.id === selectedId;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedId(c.id)}
                  className={`w-full px-4 py-3.5 text-left transition-colors ${
                    isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-medium text-slate-900">{c.customer.name}</p>
                    <StatusBadge label={c.status} />
                  </div>
                  <p className="text-xs text-slate-500">{c.customer.email}</p>
                  {lastMsg ? (
                    <p className="mt-1.5 truncate text-xs text-slate-600">{lastMsg.content}</p>
                  ) : null}
                  <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                    <span>{c._count.messages} messages</span>
                    <span>{new Date(c.updatedAt).toLocaleString()}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Right thread detail */}
      <div className="lg:col-span-7">
        {!selectedId ? (
          <div className="flex h-full min-h-[320px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
            <MessageSquare className="mb-2 h-7 w-7 text-slate-400" />
            <p className="text-sm font-medium text-slate-700">Select a conversation</p>
            <p className="mt-1 text-xs text-slate-500">
              View the full transcript and rate AI responses as Good or Bad.
            </p>
          </div>
        ) : detailQuery.isLoading ? (
          <LoadingSkeleton rows={5} />
        ) : detailQuery.data?.conversation ? (
          <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
              <div>
                <p className="font-semibold text-slate-900">
                  {detailQuery.data.conversation.customer.name}
                </p>
                <p className="text-xs text-slate-500">
                  {detailQuery.data.conversation.customer.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  statusMutation.mutate({
                    id: detailQuery.data!.conversation.id,
                    status: detailQuery.data!.conversation.status === 'OPEN' ? 'CLOSED' : 'OPEN'
                  })
                }
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {detailQuery.data.conversation.status === 'OPEN'
                  ? 'Close Conversation'
                  : 'Reopen Conversation'}
              </button>
            </div>

            <div className="max-h-[600px] space-y-4 overflow-y-auto p-5">
              {detailQuery.data.conversation.messages.map((m) => (
                <div key={m.id} className="space-y-1.5">
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span className="font-semibold text-slate-700">{m.senderType}</span>
                    <span>· {new Date(m.createdAt).toLocaleString()}</span>
                  </div>
                  <div
                    className={`rounded-xl border p-3.5 text-sm whitespace-pre-wrap ${
                      m.senderType === 'CUSTOMER'
                        ? 'border-blue-100 bg-blue-50/50 text-slate-900'
                        : m.senderType === 'MANAGER'
                          ? 'border-emerald-200 bg-emerald-50/50 text-slate-900'
                          : 'border-slate-200 bg-slate-50 text-slate-900'
                    }`}
                  >
                    {m.content}
                  </div>
                  {m.senderType === 'AI' ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {m.answerFeedback.length > 0 ? (
                        m.answerFeedback.map((fb) => (
                          <StatusBadge
                            key={fb.id}
                            label={`Rated ${fb.rating}`}
                            variant={fb.rating}
                          />
                        ))
                      ) : null}
                      <button
                        type="button"
                        onClick={() =>
                          feedbackMutation.mutate({ messageId: m.id, rating: 'GOOD' })
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-emerald-50 hover:text-emerald-700"
                      >
                        <ThumbsUp className="h-3.5 w-3.5" />
                        Good
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setBadTargetMsgId(m.id);
                          setCorrection('');
                          setCreateLesson(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-red-50 hover:text-red-700"
                      >
                        <ThumbsDown className="h-3.5 w-3.5" />
                        Bad & Correct
                      </button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      <Modal
        open={Boolean(badTargetMsgId)}
        onClose={() => setBadTargetMsgId(null)}
        title="Provide Corrected Answer"
        description="Mark this AI answer as Bad and optionally save a store-specific lesson."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!badTargetMsgId) return;
            feedbackMutation.mutate({
              messageId: badTargetMsgId,
              rating: 'BAD',
              correction,
              createLesson
            });
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-sm font-medium text-slate-700">Corrected Answer</label>
            <textarea
              rows={4}
              required={createLesson}
              value={correction}
              onChange={(e) => setCorrection(e.target.value)}
              placeholder="Write the accurate store answer..."
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={createLesson}
              onChange={(e) => setCreateLesson(e.target.checked)}
            />
            Save immediately as an active store lesson
          </label>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setBadTargetMsgId(null)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={feedbackMutation.isPending}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
            >
              {feedbackMutation.isPending ? 'Saving...' : 'Submit Feedback'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
