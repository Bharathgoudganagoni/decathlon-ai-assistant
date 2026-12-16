import { useQuery } from '@tanstack/react-query';
import {
  BookOpen,
  Copy,
  GraduationCap,
  HelpCircle,
  MessageSquare,
  MessagesSquare,
  Sparkles,
  ThumbsUp
} from 'lucide-react';
import { BarComparisonChart } from '../../components/Charts';
import { MetricCard } from '../../components/MetricCard';
import { ErrorState, LoadingSkeleton } from '../../components/StateViews';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { apiRequest } from '../../lib/api';

interface StoreAnalyticsResponse {
  summary: {
    totalConversations: number;
    questionsReceived: number;
    aiAnsweredQuestions: number;
    pendingQuestions: number;
    answeredPendingQuestions: number;
    goodFeedback: number;
    badFeedback: number;
    activeLessons: number;
  };
  knowledgeStats: {
    total: number;
    active: number;
    byType: { TEXT: number; PDF: number; PRICE_LIST: number };
    failed: number;
  };
  dailyActivity: Array<{
    date: string;
    questions: number;
    aiAnswers: number;
  }>;
}

export function StoreDashboardPage() {
  const { user } = useAuth();
  const { showToast } = useToast();

  const query = useQuery({
    queryKey: ['store-analytics'],
    queryFn: () => apiRequest<StoreAnalyticsResponse>('/api/analytics/store')
  });

  if (query.isLoading) return <LoadingSkeleton rows={6} />;
  if (query.isError) {
    return <ErrorState message={(query.error as Error).message} onRetry={() => query.refetch()} />;
  }

  const data = query.data!;
  const chatUrl = `${window.location.origin}/chat/${user?.store.slug}`;

  const copyChatUrl = async () => {
    await navigator.clipboard.writeText(chatUrl);
    showToast('Customer chat URL copied', 'success');
  };

  return (
    <div className="space-y-6">
      {/* Shareable Customer Chat Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/70 px-5 py-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-blue-700">
            Store Customer Chat Link
          </p>
          <p className="mt-0.5 text-sm font-medium text-slate-900">{chatUrl}</p>
        </div>
        <button
          type="button"
          onClick={copyChatUrl}
          className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-xs font-semibold text-blue-700 ring-1 ring-blue-200 hover:bg-blue-50"
        >
          <Copy className="h-3.5 w-3.5" />
          Copy Chat Link
        </button>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Total Conversations"
          value={data.summary.totalConversations}
          icon={MessagesSquare}
          tone="blue"
        />
        <MetricCard
          label="Questions Received"
          value={data.summary.questionsReceived}
          subtext={`${data.summary.aiAnsweredQuestions} AI responses`}
          icon={MessageSquare}
        />
        <MetricCard
          label="Pending Questions"
          value={data.summary.pendingQuestions}
          subtext={`${data.summary.answeredPendingQuestions} resolved`}
          icon={HelpCircle}
          tone="amber"
        />
        <MetricCard
          label="Feedback (Good / Bad)"
          value={`${data.summary.goodFeedback} / ${data.summary.badFeedback}`}
          icon={ThumbsUp}
          tone="emerald"
        />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <MetricCard
          label="Knowledge Base Items"
          value={`${data.knowledgeStats.active} active / ${data.knowledgeStats.total} total`}
          subtext={`Text: ${data.knowledgeStats.byType.TEXT} · PDF: ${data.knowledgeStats.byType.PDF} · Price Lists: ${data.knowledgeStats.byType.PRICE_LIST}`}
          icon={BookOpen}
          tone="blue"
        />
        <MetricCard
          label="Active Store Lessons"
          value={data.summary.activeLessons}
          subtext="Manager corrections prioritized in AI retrieval"
          icon={GraduationCap}
          tone="emerald"
        />
      </div>

      <BarComparisonChart
        title="Recent Store Activity (Questions Received)"
        items={data.dailyActivity.map((d) => ({
          label: d.date,
          primary: d.questions
        }))}
        emptyLabel="No customer conversations recorded in the last 14 days"
      />
    </div>
  );
}
