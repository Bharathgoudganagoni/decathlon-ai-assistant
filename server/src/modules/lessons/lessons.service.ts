
import { withTenantTransaction } from '../../db/tenantContext';
import { AppError, ForbiddenError, NotFoundError } from '../../utils/errors';
import { recordAuditLog } from '../audit/audit.service';
import { getLlmProvider } from '../chat/llm.service';
import { detectLanguage } from '../chat/orderDetector';
import { retrieveStoreSupportContext } from '../chat/rag.service';
import { getEmbeddingProvider, toPgVectorLiteral } from '../embeddings/embeddings.service';
import { getStoreOpenStatus } from '../store-settings/openingHours';

export async function listStoreLessons(storeId: string) {
  return withTenantTransaction(
    { storeId, role: 'STORE_MANAGER' },
    async (tx) => {
      return tx.lesson.findMany({
        where: { storeId },
        include: {
          creator: { select: { id: true, name: true, email: true } },
          sourceFeedback: {
            include: {
              message: { select: { id: true, content: true, createdAt: true } }
            }
          }
        },
        orderBy: { createdAt: 'desc' }
      });
    }
  );
}

export async function createLessonFromFeedback(params: {
  storeId: string;
  userId: string;
  sourceFeedbackId: string;
  question?: string;
  correctedAnswer: string;
  isActive?: boolean;
}) {
  const feedback = await withTenantTransaction(
    { storeId: params.storeId, role: 'STORE_MANAGER', userId: params.userId },
    async (tx) => {
      return tx.answerFeedback.findFirst({
        where: {
          id: params.sourceFeedbackId,
          storeId: params.storeId
        },
        include: {
          message: {
            include: {
              conversation: {
                include: {
                  messages: { orderBy: { createdAt: 'asc' } }
                }
              }
            }
          }
        }
      });
    }
  );

  if (!feedback) {
    throw new NotFoundError('Source feedback not found');
  }

  if (feedback.rating !== 'BAD') {
    throw new AppError(
      'Lessons can only be created from BAD feedback',
      400,
      'INVALID_FEEDBACK_RATING'
    );
  }

  let resolvedQuestion = params.question?.trim() || '';

  if (!resolvedQuestion) {
    const msgs = feedback.message.conversation.messages;
    const idx = msgs.findIndex((m) => m.id === feedback.messageId);

    for (let i = idx - 1; i >= 0; i--) {
      if (msgs[i].senderType === 'CUSTOMER') {
        resolvedQuestion = msgs[i].content;
        break;
      }
    }
  }

  if (!resolvedQuestion) {
    resolvedQuestion = 'Customer support inquiry';
  }

  const embedder = getEmbeddingProvider();
  const vec = await embedder.embed(resolvedQuestion, 'RETRIEVAL_DOCUMENT');
  const vecLiteral = toPgVectorLiteral(vec);

  return withTenantTransaction(
    { storeId: params.storeId, role: 'STORE_MANAGER', userId: params.userId },
    async (tx) => {
      const lesson = await tx.lesson.create({
        data: {
          storeId: params.storeId,
          sourceFeedbackId: feedback.id,
          question: resolvedQuestion,
          correctedAnswer: params.correctedAnswer,
          isActive: params.isActive ?? true,
          createdBy: params.userId
        }
      });

      await tx.$executeRaw`
        UPDATE lessons
        SET embedding = ${vecLiteral}::vector
        WHERE id = ${lesson.id}::uuid
          AND store_id = ${params.storeId}::uuid
      `;

      await recordAuditLog(
        {
          storeId: params.storeId,
          userId: params.userId,
          action: 'LESSON_CREATED',
          entityType: 'LESSON',
          entityId: lesson.id,
          details: { sourceFeedbackId: feedback.id }
        },
        tx
      );

      return lesson;
    }
  );
}

export async function updateLesson(params: {
  storeId: string;
  userId: string;
  lessonId: string;
  question?: string;
  correctedAnswer?: string;
  isActive?: boolean;
}) {
  const existing = await withTenantTransaction(
    { storeId: params.storeId, role: 'STORE_MANAGER', userId: params.userId },
    async (tx) => {
      return tx.lesson.findFirst({
        where: {
          id: params.lessonId,
          storeId: params.storeId
        }
      });
    }
  );

  if (!existing) {
    throw new NotFoundError('Lesson not found');
  }

  let vecLiteral: string | null = null;

  if (params.question && params.question !== existing.question) {
    const embedder = getEmbeddingProvider();
    const vec = await embedder.embed(params.question, 'RETRIEVAL_DOCUMENT');
    vecLiteral = toPgVectorLiteral(vec);
  }

  return withTenantTransaction(
    { storeId: params.storeId, role: 'STORE_MANAGER', userId: params.userId },
    async (tx) => {
      const updated = await tx.lesson.update({
        where: { id: existing.id },
        data: {
          ...(params.question !== undefined ? { question: params.question } : {}),
          ...(params.correctedAnswer !== undefined ? { correctedAnswer: params.correctedAnswer } : {}),
          ...(params.isActive !== undefined ? { isActive: params.isActive } : {})
        }
      });

      if (vecLiteral) {
        await tx.$executeRaw`
          UPDATE lessons
          SET embedding = ${vecLiteral}::vector
          WHERE id = ${existing.id}::uuid
            AND store_id = ${params.storeId}::uuid
        `;
      }

      await recordAuditLog(
        {
          storeId: params.storeId,
          userId: params.userId,
          action: 'LESSON_UPDATED',
          entityType: 'LESSON',
          entityId: existing.id
        },
        tx
      );

      return updated;
    }
  );
}

export async function deleteLesson(params: {
  storeId: string;
  userId: string;
  lessonId: string;
}) {
  const existing = await withTenantTransaction(
    { storeId: params.storeId, role: 'STORE_MANAGER', userId: params.userId },
    async (tx) => {
      return tx.lesson.findFirst({
        where: {
          id: params.lessonId,
          storeId: params.storeId
        }
      });
    }
  );

  if (!existing) {
    throw new NotFoundError('Lesson not found');
  }

  await withTenantTransaction(
    { storeId: params.storeId, role: 'STORE_MANAGER', userId: params.userId },
    async (tx) => {
      await tx.lesson.delete({ where: { id: existing.id } });

      await recordAuditLog(
        {
          storeId: params.storeId,
          userId: params.userId,
          action: 'LESSON_DELETED',
          entityType: 'LESSON',
          entityId: existing.id
        },
        tx
      );
    }
  );
}

/**
 * "Ask this question again": compares previous AI answer, corrected lesson answer,
 * and fresh AI answer after store-isolated RAG retrieval.
 */
export async function retestLessonQuestion(params: {
  storeId: string;
  lessonId: string;
}) {
  const lesson = await withTenantTransaction(
    { storeId: params.storeId, role: 'STORE_MANAGER' },
    async (tx) => {
      return tx.lesson.findFirst({
        where: {
          id: params.lessonId,
          storeId: params.storeId
        },
        include: {
          store: { include: { storeHoursExceptions: true } },
          sourceFeedback: {
            include: { message: true }
          }
        }
      });
    }
  );

  if (!lesson) {
    throw new NotFoundError('Lesson not found');
  }

  const retrieval = await retrieveStoreSupportContext({
    storeId: params.storeId,
    query: lesson.question
  });

  const storeStatus = getStoreOpenStatus(
    lesson.store,
    lesson.store.storeHoursExceptions
  );

  const language = detectLanguage(lesson.question);
  const llm = getLlmProvider();

  const updated = await llm.generateSupportReply({
    storeName: lesson.store.name,
    storeStatus,
    language,
    question: lesson.question,
    history: [],
    retrieval
  });

  return {
    lessonId: lesson.id,
    question: lesson.question,
    isActive: lesson.isActive,
    previousAiAnswer: lesson.sourceFeedback.message.content,
    correctedLessonAnswer: lesson.correctedAnswer,
    updatedAnswer: updated.answer,
    canAnswer: updated.canAnswer,
    matchedLessons: retrieval.lessons,
    usedSourceIds: updated.usedSourceIds
  };
}
