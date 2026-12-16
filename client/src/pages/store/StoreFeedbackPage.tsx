import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GraduationCap, ThumbsDown, ThumbsUp } from 'lucide-react';
import { Modal } from '../../components/Modal';
import { EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '../../components/StateViews';
import { useToast } from '../../context/ToastContext';
import { apiRequest } from '../../lib/api';

interface FeedbackRow {
  id: string;
  messageId: string;
  rating: 'GOOD' | 'BAD';
  correction: string | null;
  createdAt: string;
  originalQuestion: string;
  aiAnswer: string;
  customer: { name: string; email: string };
  lessons: Array<{ id: string; isActive: boolean }>;
}

interface ReviewableAiMessage {
  id: string;
  customerQuestion: string;
  aiAnswer: string;
  createdAt: string;
  customer: { name: string; email: string };
  feedback: Array<{ id: string; rating: 'GOOD' | 'BAD' }>;
}

export function StoreFeedbackPage() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const [tab, setTab] = useState<'review' | 'history'>('review');
  const [ratingFilter, setRatingFilter] = useState<string>('');
  const [badModal, setBadModal] = useState<{
    mode: 'new_feedback' | 'to_lesson';
    messageId?: string;
    feedbackId?: string;
    question: string;
    aiAnswer: string;
    correction: string;
  } | null>(null);

  const messagesQuery = useQuery({
    queryKey: ['store-feedback-messages'],
    queryFn: () => apiRequest<{ messages: ReviewableAiMessage[] }>('/api/feedback/messages')
  });

  const historyQuery = useQuery({
    queryKey: ['store-feedback', ratingFilter],
    queryFn: () =>
      apiRequest<{ feedback: FeedbackRow[] }>(
        `/api/feedback${ratingFilter ? `?rating=${ratingFilter}` : ''}`
      )
  });

  const submitFeedbackMutation = useMutation({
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
    onSuccess: (_d, vars) => {
      showToast(
        vars.rating === 'GOOD' ? 'Feedback recorded as Good' : 'Bad feedback & lesson saved',
        'success'
      );
      setBadModal(null);
      void queryClient.invalidateQueries({ queryKey: ['store-feedback-messages'] });
      void queryClient.invalidateQueries({ queryKey: ['store-feedback'] });
      void queryClient.invalidateQueries({ queryKey: ['store-lessons'] });
      void queryClient.invalidateQueries({ queryKey: ['store-analytics'] });
    },
    onError: (err: Error) => showToast(err.message, 'error')
  });

  const createLessonMutation = useMutation({
    mutationFn: (payload: { sourceFeedbackId: string; question: string; correctedAnswer: string }) =>
      apiRequest('/api/lessons', {
        method: 'POST',
        body: JSON.stringify(payload)
      }),
    onSuccess: () => {
      showToast('Store lesson created from feedback', 'success');
      setBadModal(null);
      void queryClient.invalidateQueries({ queryKey: ['store-feedback'] });
      void queryClient.invalidateQueries({ queryKey: ['store-lessons'] });
      void queryClient.invalidateQueries({ queryKey: ['store-analytics'] });
    },
    onError: (err: Error) => showToast(err.message, 'error')
  });

  const reviewMessages = messagesQuery.data?.messages ?? [];
  const feedbackRows = historyQuery.data?.feedback ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">AI Answer Feedback</h2>
          <p className="text-sm text-slate-500">
            Rate AI responses as Good or Bad and convert corrections into reusable store lessons.
          </p>
        </div>
        <div className="flex rounded-lg border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setTab('review')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium ${
              tab === 'review' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Review AI Answers
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium ${
              tab === 'history' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Feedback History
          </button>
        </div>
      </div>

      {tab === 'review' ? (
        messagesQuery.isLoading ? (
          <LoadingSkeleton rows={4} />
        ) : messagesQuery.isError ? (
          <ErrorState
            message={(messagesQuery.error as Error).message}
            onRetry={() => messagesQuery.refetch()}
          />
        ) : reviewMessages.length === 0 ? (
          <EmptyState
            title="No AI responses to review yet"
            description="Customer chat AI replies will appear here for quality review."
          />
        ) : (
          <div className="space-y-3">
            {reviewMessages.map((msg) => (
              <div
                key={msg.id}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span>
                    Customer: <strong className="text-slate-800">{msg.customer.name}</strong> (
                    {msg.customer.email})
                  </span>
                  <div className="flex items-center gap-2">
                    {msg.feedback.map((f) => (
                      <StatusBadge key={f.id} label={f.rating} />
                    ))}
                    <span>{new Date(msg.createdAt).toLocaleString()}</span>
                  </div>
                </div>
                <p className="mt-2 text-sm font-medium text-slate-900">
                  Q: {msg.customerQuestion || '(conversation message)'}
                </p>
                <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700 whitespace-pre-wrap">
                  {msg.aiAnswer}
                </div>
                <div className="mt-3 flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      submitFeedbackMutation.mutate({ messageId: msg.id, rating: 'GOOD' })
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                  >
                    <ThumbsUp className="h-3.5 w-3.5" />
                    Good
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setBadModal({
                        mode: 'new_feedback',
                        messageId: msg.id,
                        question: msg.customerQuestion,
                        aiAnswer: msg.aiAnswer,
                        correction: ''
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100"
                  >
                    <ThumbsDown className="h-3.5 w-3.5" />
                    Bad & Correct
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      ) : (
        <div className="space-y-3">
          <div className="flex justify-end">
            <select
              value={ratingFilter}
              onChange={(e) => setRatingFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            >
              <option value="">All ratings</option>
              <option value="GOOD">Good</option>
              <option value="BAD">Bad</option>
            </select>
          </div>
          {historyQuery.isLoading ? (
            <LoadingSkeleton rows={4} />
          ) : historyQuery.isError ? (
            <ErrorState
              message={(historyQuery.error as Error).message}
              onRetry={() => historyQuery.refetch()}
            />
          ) : feedbackRows.length === 0 ? (
            <EmptyState title="No feedback recorded" description="Rate AI responses to see history here." />
          ) : (
            feedbackRows.map((fb) => (
              <div
                key={fb.id}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <StatusBadge label={fb.rating} />
                    <span className="text-xs text-slate-500">
                      {new Date(fb.createdAt).toLocaleString()}
                    </span>
                  </div>
                  {fb.rating === 'BAD' && fb.lessons.length === 0 ? (
                    <button
                      type="button"
                      onClick={() =>
                        setBadModal({
                          mode: 'to_lesson',
                          feedbackId: fb.id,
                          question: fb.originalQuestion,
                          aiAnswer: fb.aiAnswer,
                          correction: fb.correction ?? ''
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
                    >
                      <GraduationCap className="h-3.5 w-3.5" />
                      Convert to Lesson
                    </button>
                  ) : fb.lessons.length > 0 ? (
                    <StatusBadge label="Lesson Created" variant="ACTIVE" />
                  ) : null}
                </div>
                <p className="mt-2 text-sm font-medium text-slate-900">Q: {fb.originalQuestion}</p>
                <p className="mt-1 text-xs text-slate-600">AI Answer: {fb.aiAnswer}</p>
                {fb.correction ? (
                  <p className="mt-2 rounded-lg bg-emerald-50 p-2.5 text-xs text-emerald-900">
                    Correction: {fb.correction}
                  </p>
                ) : null}
              </div>
            ))
          )}
        </div>
      )}

      <Modal
        open={Boolean(badModal)}
        onClose={() => setBadModal(null)}
        title="Correct AI Answer & Create Lesson"
      >
        {badModal ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (badModal.mode === 'new_feedback' && badModal.messageId) {
                submitFeedbackMutation.mutate({
                  messageId: badModal.messageId,
                  rating: 'BAD',
                  correction: badModal.correction,
                  createLesson: true
                });
              } else if (badModal.mode === 'to_lesson' && badModal.feedbackId) {
                createLessonMutation.mutate({
                  sourceFeedbackId: badModal.feedbackId,
                  question: badModal.question || 'Customer inquiry',
                  correctedAnswer: badModal.correction
                });
              }
            }}
            className="space-y-4 text-sm"
          >
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="font-medium text-slate-900">Original Question</p>
              <p className="mt-1 text-slate-700">{badModal.question || '—'}</p>
            </div>
            <div className="rounded-lg bg-red-50/50 p-3">
              <p className="font-medium text-red-900">Original AI Answer</p>
              <p className="mt-1 text-red-800">{badModal.aiAnswer}</p>
            </div>
            <div>
              <label className="block font-medium text-slate-700">Corrected Store Answer</label>
              <textarea
                rows={4}
                required
                minLength={2}
                value={badModal.correction}
                onChange={(e) => setBadModal({ ...badModal, correction: e.target.value })}
                placeholder="Enter the exact correct answer for this store..."
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBadModal(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitFeedbackMutation.isPending || createLessonMutation.isPending}
                className="rounded-lg bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700"
              >
                Save Correction as Lesson
              </button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
