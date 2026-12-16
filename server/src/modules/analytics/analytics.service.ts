
import { withTenantTransaction } from '../../db/tenantContext';
import { NotFoundError } from '../../utils/errors';

export async function getHqDashboardAnalytics() {
  return withTenantTransaction(
    { storeId: null, role: 'HQ_ADMIN' },
    async (tx) => {
      const [
        retailStores,
        totalCustomerQuestions,
        totalAiAnswers,
        goodAnswers,
        badAnswers,
        pendingQuestionsCount,
        weeklyStoreActivity,
        weeklyFeedbackRaw,
        topUnansweredRaw
      ] = await Promise.all([
        tx.store.findMany({
          where: { isSystemRecord: false },
          include: {
            _count: {
              select: {
                conversations: true,
                knowledgeItems: true,
                lessons: { where: { isActive: true } }
              }
            }
          },
          orderBy: { name: 'asc' }
        }),
        tx.message.count({
          where: { senderType: 'CUSTOMER', store: { isSystemRecord: false } }
        }),
        tx.message.count({
          where: { senderType: 'AI', store: { isSystemRecord: false } }
        }),
        tx.answerFeedback.count({
          where: { rating: 'GOOD', store: { isSystemRecord: false } }
        }),
        tx.answerFeedback.count({
          where: { rating: 'BAD', store: { isSystemRecord: false } }
        }),
        tx.pendingQuestion.count({
          where: { status: 'PENDING', store: { isSystemRecord: false } }
        }),
        tx.$queryRaw<
          Array<{
            store_id: string;
            store_name: string;
            week_start: Date;
            question_count: bigint;
          }>
        >`
          SELECT
            s.id AS store_id,
            s.name AS store_name,
            DATE_TRUNC('week', m.created_at) AS week_start,
            COUNT(*)::bigint AS question_count
          FROM messages m
          INNER JOIN stores s ON s.id = m.store_id
          WHERE s.is_system_record = FALSE
            AND m.sender_type = 'CUSTOMER'
            AND m.created_at >= NOW() - INTERVAL '8 weeks'
          GROUP BY s.id, s.name, DATE_TRUNC('week', m.created_at)
          ORDER BY week_start ASC, s.name ASC
        `,
        tx.$queryRaw<
          Array<{
            week_start: Date;
            good_count: bigint;
            bad_count: bigint;
          }>
        >`
          SELECT
            DATE_TRUNC('week', af.created_at) AS week_start,
            COUNT(*) FILTER (WHERE af.rating = 'GOOD')::bigint AS good_count,
            COUNT(*) FILTER (WHERE af.rating = 'BAD')::bigint AS bad_count
          FROM answer_feedback af
          INNER JOIN stores s ON s.id = af.store_id
          WHERE s.is_system_record = FALSE
            AND af.created_at >= NOW() - INTERVAL '8 weeks'
          GROUP BY DATE_TRUNC('week', af.created_at)
          ORDER BY week_start ASC
        `,
        tx.$queryRaw<
          Array<{
            normalized_question: string;
            sample_question: string;
            total_count: bigint;
            pending_count: bigint;
            store_names: string[];
          }>
        >`
          SELECT
            LOWER(TRIM(pq.question)) AS normalized_question,
            MIN(pq.question) AS sample_question,
            COUNT(*)::bigint AS total_count,
            COUNT(*) FILTER (WHERE pq.status = 'PENDING')::bigint AS pending_count,
            ARRAY_AGG(DISTINCT s.name) AS store_names
          FROM pending_questions pq
          INNER JOIN stores s ON s.id = pq.store_id
          WHERE s.is_system_record = FALSE
          GROUP BY LOWER(TRIM(pq.question))
          ORDER BY pending_count DESC, total_count DESC
          LIMIT 5
        `
      ]);

      const perStoreCounts = await tx.$queryRaw<
        Array<{
          store_id: string;
          customer_questions: bigint;
          ai_answers: bigint;
          good_answers: bigint;
          bad_answers: bigint;
          pending_questions: bigint;
        }>
      >`
        SELECT
          s.id AS store_id,
          (SELECT COUNT(*) FROM messages m WHERE m.store_id = s.id AND m.sender_type = 'CUSTOMER')::bigint AS customer_questions,
          (SELECT COUNT(*) FROM messages m WHERE m.store_id = s.id AND m.sender_type = 'AI')::bigint AS ai_answers,
          (SELECT COUNT(*) FROM answer_feedback af WHERE af.store_id = s.id AND af.rating = 'GOOD')::bigint AS good_answers,
          (SELECT COUNT(*) FROM answer_feedback af WHERE af.store_id = s.id AND af.rating = 'BAD')::bigint AS bad_answers,
          (SELECT COUNT(*) FROM pending_questions pq WHERE pq.store_id = s.id AND pq.status = 'PENDING')::bigint AS pending_questions
        FROM stores s
        WHERE s.is_system_record = FALSE
      `;

      const countsByStore = new Map(
        perStoreCounts.map((r) => [r.store_id, r])
      );

      const storePerformance = retailStores.map((store) => {
        const metrics = countsByStore.get(store.id);

        return {
          storeId: store.id,
          name: store.name,
          slug: store.slug,
          city: store.city,
          isActive: store.isActive,
          conversations: store._count.conversations,
          knowledgeItems: store._count.knowledgeItems,
          activeLessons: store._count.lessons,
          customerQuestions: Number(metrics?.customer_questions ?? 0),
          aiAnswers: Number(metrics?.ai_answers ?? 0),
          goodAnswers: Number(metrics?.good_answers ?? 0),
          badAnswers: Number(metrics?.bad_answers ?? 0),
          pendingQuestions: Number(metrics?.pending_questions ?? 0)
        };
      });

      return {
        summary: {
          totalStores: retailStores.length,
          activeStores: retailStores.filter((s) => s.isActive).length,
          totalCustomerQuestions,
          totalAiAnswers,
          goodAnswers,
          badAnswers,
          pendingQuestions: pendingQuestionsCount
        },
        storePerformance,
        weeklyQuestionsPerStore: weeklyStoreActivity.map((r) => ({
          storeId: r.store_id,
          storeName: r.store_name,
          weekStart: r.week_start.toISOString().slice(0, 10),
          questionCount: Number(r.question_count)
        })),
        weeklyFeedback: weeklyFeedbackRaw.map((r) => ({
          weekStart: r.week_start.toISOString().slice(0, 10),
          goodCount: Number(r.good_count),
          badCount: Number(r.bad_count)
        })),
        topUnansweredQuestions: topUnansweredRaw.map((r) => ({
          question: r.sample_question,
          totalCount: Number(r.total_count),
          pendingCount: Number(r.pending_count),
          stores: r.store_names
        }))
      };
    }
  );
}

export async function getStoreDashboardAnalytics(storeId: string) {
  return withTenantTransaction(
    { storeId, role: 'STORE_MANAGER' },
    async (tx) => {
      const [
        totalConversations,
        questionsReceived,
        aiAnsweredQuestions,
        pendingQuestions,
        answeredPendingQuestions,
        goodFeedback,
        badFeedback,
        knowledgeItems,
        activeLessons,
        weeklyDailyActivity
      ] = await Promise.all([
        tx.conversation.count({ where: { storeId } }),
        tx.message.count({ where: { storeId, senderType: 'CUSTOMER' } }),
        tx.message.count({ where: { storeId, senderType: 'AI' } }),
        tx.pendingQuestion.count({ where: { storeId, status: 'PENDING' } }),
        tx.pendingQuestion.count({ where: { storeId, status: 'ANSWERED' } }),
        tx.answerFeedback.count({ where: { storeId, rating: 'GOOD' } }),
        tx.answerFeedback.count({ where: { storeId, rating: 'BAD' } }),
        tx.knowledgeItem.findMany({
          where: { storeId, scope: 'STORE' },
          select: {
            type: true,
            isActive: true,
            processingStatus: true
          }
        }),
        tx.lesson.count({ where: { storeId, isActive: true } }),
        tx.$queryRaw<
          Array<{
            day: Date;
            questions: bigint;
            ai_answers: bigint;
          }>
        >`
          SELECT
            DATE_TRUNC('day', created_at) AS day,
            COUNT(*) FILTER (WHERE sender_type = 'CUSTOMER')::bigint AS questions,
            COUNT(*) FILTER (WHERE sender_type = 'AI')::bigint AS ai_answers
          FROM messages
          WHERE store_id = ${storeId}::uuid
            AND created_at >= NOW() - INTERVAL '14 days'
          GROUP BY DATE_TRUNC('day', created_at)
          ORDER BY day ASC
        `
      ]);

      return {
        summary: {
          totalConversations,
          questionsReceived,
          aiAnsweredQuestions,
          pendingQuestions,
          answeredPendingQuestions,
          goodFeedback,
          badFeedback,
          activeLessons
        },
        knowledgeStats: {
          total: knowledgeItems.length,
          active: knowledgeItems.filter((k) => k.isActive).length,
          byType: {
            TEXT: knowledgeItems.filter((k) => k.type === 'TEXT').length,
            PDF: knowledgeItems.filter((k) => k.type === 'PDF').length,
            PRICE_LIST: knowledgeItems.filter((k) => k.type === 'PRICE_LIST').length
          },
          failed: knowledgeItems.filter((k) => k.processingStatus === 'FAILED').length
        },
        dailyActivity: weeklyDailyActivity.map((r) => ({
          date: r.day.toISOString().slice(0, 10),
          questions: Number(r.questions),
          aiAnswers: Number(r.ai_answers)
        }))
      };
    }
  );
}

export async function getHqStoreAnalytics(storeId: string) {
  return withTenantTransaction({ storeId: null, role: 'HQ_ADMIN' }, async (tx) => {
    const store = await tx.store.findFirst({
      where: { id: storeId, isSystemRecord: false },
      select: {
        id: true,
        name: true,
        slug: true,
        city: true,
        timezone: true,
        isActive: true
      }
    });
    if (!store) {
      throw new NotFoundError('Retail store not found');
    }

    const [storeMetrics, topUnansweredRaw] = await Promise.all([
      getStoreDashboardAnalytics(storeId),
      tx.$queryRaw<
        Array<{
          sample_question: string;
          total_count: bigint;
          pending_count: bigint;
        }>
      >`
        SELECT
          MIN(question) AS sample_question,
          COUNT(*)::bigint AS total_count,
          COUNT(*) FILTER (WHERE status = 'PENDING')::bigint AS pending_count
        FROM pending_questions
        WHERE store_id = ${storeId}::uuid
        GROUP BY LOWER(TRIM(question))
        ORDER BY pending_count DESC, total_count DESC
        LIMIT 5
      `
    ]);

    return {
      store,
      ...storeMetrics,
      topUnansweredQuestions: topUnansweredRaw.map((r) => ({
        question: r.sample_question,
        totalCount: Number(r.total_count),
        pendingCount: Number(r.pending_count)
      }))
    };
  });
}
