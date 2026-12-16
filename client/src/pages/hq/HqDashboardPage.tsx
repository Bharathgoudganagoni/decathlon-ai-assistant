import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  HelpCircle,
  MessageSquare,
  Store,
  ThumbsDown,
  ThumbsUp
} from 'lucide-react';
import { BarComparisonChart } from '../../components/Charts';
import { ColumnDef, DataTable } from '../../components/DataTable';
import { MetricCard } from '../../components/MetricCard';
import { Modal } from '../../components/Modal';
import { EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '../../components/StateViews';
import { apiRequest } from '../../lib/api';

interface HqStoreDetailResponse {
  store: {
    id: string;
    name: string;
    slug: string;
    city: string | null;
    timezone: string;
    isActive: boolean;
  };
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
  };
  dailyActivity: Array<{ date: string; questions: number; aiAnswers: number }>;
  topUnansweredQuestions: Array<{
    question: string;
    totalCount: number;
    pendingCount: number;
  }>;
}

interface HqAnalyticsResponse {
  summary: {
    totalStores: number;
    activeStores: number;
    totalCustomerQuestions: number;
    totalAiAnswers: number;
    goodAnswers: number;
    badAnswers: number;
    pendingQuestions: number;
  };
  storePerformance: Array<{
    storeId: string;
    name: string;
    slug: string;
    city: string | null;
    isActive: boolean;
    conversations: number;
    knowledgeItems: number;
    activeLessons: number;
    customerQuestions: number;
    aiAnswers: number;
    goodAnswers: number;
    badAnswers: number;
    pendingQuestions: number;
  }>;
  weeklyQuestionsPerStore: Array<{
    storeId: string;
    storeName: string;
    weekStart: string;
    questionCount: number;
  }>;
  weeklyFeedback: Array<{
    weekStart: string;
    goodCount: number;
    badCount: number;
  }>;
  topUnansweredQuestions: Array<{
    question: string;
    totalCount: number;
    pendingCount: number;
    stores: string[];
  }>;
}

export function HqDashboardPage() {
  const [selectedStoreId, setSelectedStoreId] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['hq-analytics'],
    queryFn: () => apiRequest<HqAnalyticsResponse>('/api/analytics/hq')
  });

  const storeDetailQuery = useQuery({
    queryKey: ['hq-store-analytics', selectedStoreId],
    enabled: Boolean(selectedStoreId),
    queryFn: () =>
      apiRequest<HqStoreDetailResponse>(`/api/analytics/hq/stores/${selectedStoreId}`)
  });

  if (query.isLoading) return <LoadingSkeleton rows={6} />;
  if (query.isError) {
    return <ErrorState message={(query.error as Error).message} onRetry={() => query.refetch()} />;
  }

  const data = query.data!;

  const perfColumns: ColumnDef<HqAnalyticsResponse['storePerformance'][number]>[] = [
    {
      key: 'name',
      header: 'Store',
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900">{r.name}</p>
          <p className="text-xs text-slate-500">
            /{r.slug} {r.city ? `· ${r.city}` : ''}
          </p>
        </div>
      )
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <StatusBadge label={r.isActive ? 'Active' : 'Inactive'} variant={r.isActive ? 'ACTIVE' : 'INACTIVE'} />
      )
    },
    { key: 'questions', header: 'Questions', render: (r) => r.customerQuestions },
    { key: 'ai', header: 'AI Answers', render: (r) => r.aiAnswers },
    { key: 'good', header: 'Good', render: (r) => <span className="text-emerald-700 font-medium">{r.goodAnswers}</span> },
    { key: 'bad', header: 'Bad', render: (r) => <span className="text-red-600 font-medium">{r.badAnswers}</span> },
    { key: 'pending', header: 'Pending', render: (r) => <span className="text-amber-700 font-medium">{r.pendingQuestions}</span> },
    { key: 'kb', header: 'KB / Lessons', render: (r) => `${r.knowledgeItems} / ${r.activeLessons}` },
    {
      key: 'inspect',
      header: 'Analytics',
      render: (r) => (
        <button
          type="button"
          onClick={() => setSelectedStoreId(r.storeId)}
          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50"
        >
          <BarChart3 className="h-3.5 w-3.5" />
          View Details
        </button>
      )
    }
  ];

  // Group weekly questions by store+week label
  const weeklyQuestionChartItems = data.weeklyQuestionsPerStore.slice(-10).map((item) => ({
    label: `${item.storeName} (${item.weekStart})`,
    primary: item.questionCount
  }));

  const weeklyFeedbackChartItems = data.weeklyFeedback.map((item) => ({
    label: `Week of ${item.weekStart} (Good vs Bad)`,
    primary: item.goodCount,
    secondary: item.badCount
  }));

  return (
    <div className="space-y-6">
      {/* KPI Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Stores (Active / Total)"
          value={`${data.summary.activeStores} / ${data.summary.totalStores}`}
          icon={Store}
          tone="blue"
        />
        <MetricCard
          label="Customer Questions"
          value={data.summary.totalCustomerQuestions}
          subtext={`${data.summary.totalAiAnswers} AI responses`}
          icon={MessageSquare}
          tone="default"
        />
        <MetricCard
          label="Feedback (Good / Bad)"
          value={`${data.summary.goodAnswers} / ${data.summary.badAnswers}`}
          icon={data.summary.badAnswers > data.summary.goodAnswers ? ThumbsDown : ThumbsUp}
          tone="emerald"
        />
        <MetricCard
          label="Pending Questions"
          value={data.summary.pendingQuestions}
          icon={HelpCircle}
          tone="amber"
        />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <BarComparisonChart
          title="Weekly Questions per Store"
          items={weeklyQuestionChartItems}
          emptyLabel="No store questions logged yet"
        />
        <BarComparisonChart
          title="Weekly Feedback (Blue: Good · Red: Bad)"
          items={weeklyFeedbackChartItems}
          emptyLabel="No answer feedback recorded yet"
        />
      </div>

      {/* Top 5 Unanswered Questions */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-3 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 text-amber-600" />
          <h3 className="text-sm font-semibold text-slate-900">
            Top 5 Unanswered Questions Across All Stores
          </h3>
        </div>
        {data.topUnansweredQuestions.length === 0 ? (
          <div className="flex items-center gap-2 py-4 text-sm text-slate-500">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            No unanswered questions recorded across stores.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {data.topUnansweredQuestions.map((item, idx) => (
              <div key={idx} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <div>
                  <p className="font-medium text-slate-900">{item.question}</p>
                  <p className="text-xs text-slate-500">Stores: {item.stores.join(', ')}</p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge label={`${item.pendingCount} pending`} variant="PENDING" />
                  <span className="text-xs text-slate-500">{item.totalCount} total</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Store Performance Comparison */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">Store Performance Comparison</h3>
        {data.storePerformance.length === 0 ? (
          <EmptyState
            title="No retail stores yet"
            description="Create your first retail store in the Stores section to begin tracking store performance."
          />
        ) : (
          <DataTable
            columns={perfColumns}
            rows={data.storePerformance}
            rowKey={(r) => r.storeId}
          />
        )}
      </div>

      <Modal
        open={Boolean(selectedStoreId)}
        onClose={() => setSelectedStoreId(null)}
        title={storeDetailQuery.data?.store.name ?? 'Store Analytics'}
        description={
          storeDetailQuery.data?.store
            ? `/${storeDetailQuery.data.store.slug} · ${storeDetailQuery.data.store.timezone}`
            : undefined
        }
        maxWidthClass="max-w-2xl"
      >
        {storeDetailQuery.isLoading ? (
          <LoadingSkeleton rows={4} />
        ) : storeDetailQuery.isError ? (
          <ErrorState
            message={(storeDetailQuery.error as Error).message}
            onRetry={() => storeDetailQuery.refetch()}
          />
        ) : storeDetailQuery.data ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <MetricCard label="Conversations" value={storeDetailQuery.data.summary.totalConversations} />
              <MetricCard label="Questions" value={storeDetailQuery.data.summary.questionsReceived} />
              <MetricCard
                label="Pending"
                value={storeDetailQuery.data.summary.pendingQuestions}
                tone="amber"
              />
              <MetricCard
                label="Good / Bad"
                value={`${storeDetailQuery.data.summary.goodFeedback} / ${storeDetailQuery.data.summary.badFeedback}`}
                tone="emerald"
              />
            </div>

            <BarComparisonChart
              title="14-Day Store Activity"
              items={storeDetailQuery.data.dailyActivity.map((d) => ({
                label: d.date,
                primary: d.questions
              }))}
              emptyLabel="No recent customer questions for this store"
            />

            <div className="rounded-lg border border-slate-200 p-4">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Top Unanswered Questions (This Store)
              </h4>
              {storeDetailQuery.data.topUnansweredQuestions.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">No unanswered questions for this store.</p>
              ) : (
                <ul className="mt-2 divide-y divide-slate-200 text-sm">
                  {storeDetailQuery.data.topUnansweredQuestions.map((q, i) => (
                    <li key={i} className="flex items-center justify-between gap-2 py-2">
                      <span className="text-slate-800">{q.question}</span>
                      <StatusBadge label={`${q.pendingCount} pending`} variant="PENDING" />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
