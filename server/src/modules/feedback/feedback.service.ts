
import { withTenantTransaction } from '../../db/tenantContext';
import { AppError, ForbiddenError, NotFoundError } from '../../utils/errors';
import { recordAuditLog } from '../audit/audit.service';
import { getEmbeddingProvider, toPgVectorLiteral } from '../embeddings/embeddings.service';

export async function listStoreFeedback(params: {
  storeId: string;
  rating?: 'GOOD' | 'BAD';
}) {
  const feedbacks = await withTenantTransaction(
    { storeId: params.storeId, role: 'STORE_MANAGER' },
    async (tx) => {
      return tx.answerFeedback.findMany({
        where: {
          storeId: params.storeId,
          ...(params.rating ? { rating: params.rating } : {})
        },
        include: {
          reviewer: { select: { id: true, name: true, email: true } },
          lessons: true,
          message: {
            include: {
              conversation: {
                include: {
                  customer: { select: { id: true, name: true, email: true } },
                  messages: { orderBy: { createdAt: 'asc' } }
                }
              }
            }
          }
        },
        orderBy: { createdAt: 'desc' }
      });
    }
  );

  return feedbacks.map((fb) => {
    const convMessages = fb.message.conversation.messages;
    const msgIdx = convMessages.findIndex((m) => m.id === fb.messageId);
    let originalQuestion = '';

    for (let i = msgIdx - 1; i >= 0; i--) {
      if (convMessages[i].senderType === 'CUSTOMER') {
        originalQuestion = convMessages[i].content;
        break;
      }
    }

    return {
      id: fb.id,
      storeId: fb.storeId,
      messageId: fb.messageId,
      rating: fb.rating,
      correction: fb.correction,
      createdAt: fb.createdAt,
      reviewer: fb.reviewer,
      customer: fb.message.conversation.customer,
      conversationId: fb.message.conversationId,
      originalQuestion,
      aiAnswer: fb.message.content,
      lessons: fb.lessons
    };
  });
}

export async function listAiMessagesForReview(storeId: string) {
  const aiMessages = await withTenantTransaction(
    { storeId, role: 'STORE_MANAGER' },
    async (tx) => {
      return tx.message.findMany({
        where: {
          storeId,
          senderType: 'AI'
        },
        include: {
          conversation: {
            include: {
              customer: { select: { id: true, name: true, email: true } },
              messages: { orderBy: { createdAt: 'asc' } }
            }
          },
          answerFeedback: {
            include: { lessons: true },
            orderBy: { createdAt: 'desc' }
          }
        },
        orderBy: { createdAt: 'desc' },
        take: 100
      });
    }
  );

  return aiMessages.map((msg) => {
    const convMessages = msg.conversation.messages;
    const idx = convMessages.findIndex((m) => m.id === msg.id);
    let customerQuestion = '';

    for (let i = idx - 1; i >= 0; i--) {
      if (convMessages[i].senderType === 'CUSTOMER') {
        customerQuestion = convMessages[i].content;
        break;
      }
    }

    return {
      id: msg.id,
      conversationId: msg.conversationId,
      customer: msg.conversation.customer,
      customerQuestion,
      aiAnswer: msg.content,
      metadata: msg.metadata,
      createdAt: msg.createdAt,
      feedback: msg.answerFeedback
    };
  });
}

export async function submitAnswerFeedback(params: {
  storeId: string;
  userId: string;
  messageId: string;
  rating: 'GOOD' | 'BAD';
  correction?: string | null;
  createLesson?: boolean;
}) {
  const message = await withTenantTransaction(
    { storeId: params.storeId, role: 'STORE_MANAGER', userId: params.userId },
    async (tx) => {
      return tx.message.findFirst({
        where: {
          id: params.messageId,
          storeId: params.storeId
        },
        include: {
          conversation: {
            include: {
              messages: { orderBy: { createdAt: 'asc' } }
            }
          }
        }
      });
    }
  );

  if (!message) {
    throw new NotFoundError('AI message not found');
  }

  if (message.senderType !== 'AI') {
    throw new AppError(
      'Feedback can only be submitted on AI responses',
      400,
      'NOT_AI_MESSAGE'
    );
  }

  const convMessages = message.conversation.messages;
  const idx = convMessages.findIndex((m) => m.id === message.id);
  let originalQuestion = '';

  for (let i = idx - 1; i >= 0; i--) {
    if (convMessages[i].senderType === 'CUSTOMER') {
      originalQuestion = convMessages[i].content;
      break;
    }
  }

  let lessonVecLiteral: string | null = null;

  if (params.createLesson && params.rating === 'BAD' && params.correction) {
    const embedder = getEmbeddingProvider();
    const vec = await embedder.embed(
      originalQuestion || message.content,
      'RETRIEVAL_DOCUMENT'
    );
    lessonVecLiteral = toPgVectorLiteral(vec);
  }

  return withTenantTransaction(
    { storeId: params.storeId, role: 'STORE_MANAGER', userId: params.userId },
    async (tx) => {
      const feedback = await tx.answerFeedback.create({
        data: {
          storeId: params.storeId,
          messageId: message.id,
          rating: params.rating,
          correction: params.correction ?? null,
          reviewedBy: params.userId
        }
      });

      let lesson = null;

      if (params.createLesson && params.rating === 'BAD' && params.correction) {
        const questionText = originalQuestion || 'Customer inquiry';

        lesson = await tx.lesson.create({
          data: {
            storeId: params.storeId,
            sourceFeedbackId: feedback.id,
            question: questionText,
            correctedAnswer: params.correction,
            isActive: true,
            createdBy: params.userId
          }
        });

        if (lessonVecLiteral) {
          await tx.$executeRaw`
            UPDATE lessons
            SET embedding = ${lessonVecLiteral}::vector
            WHERE id = ${lesson.id}::uuid
              AND store_id = ${params.storeId}::uuid
          `;
        }
      }

      await recordAuditLog(
        {
          storeId: params.storeId,
          userId: params.userId,
          action: 'ANSWER_FEEDBACK_SUBMITTED',
          entityType: 'ANSWER_FEEDBACK',
          entityId: feedback.id,
          details: {
            rating: params.rating,
            createdLessonId: lesson?.id ?? null
          }
        },
        tx
      );

      return {
        feedback,
        lesson,
        originalQuestion,
        aiAnswer: message.content
      };
    }
  );
}
