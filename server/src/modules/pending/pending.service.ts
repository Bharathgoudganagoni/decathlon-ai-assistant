
import { withTenantTransaction } from '../../db/tenantContext';
import { AppError, ConflictError, NotFoundError } from '../../utils/errors';
import { recordAuditLog } from '../audit/audit.service';
import { getEmailProvider } from '../email/email.service';
import { createTextKnowledge } from '../knowledge/knowledge.service';

export async function listPendingQuestions(params: {
  storeId: string;
  status?: 'PENDING' | 'ANSWERED' | 'CLOSED';
}) {
  return withTenantTransaction(
    { storeId: params.storeId, role: 'STORE_MANAGER' },
    async (tx) => {
      return tx.pendingQuestion.findMany({
        where: {
          storeId: params.storeId,
          ...(params.status ? { status: params.status } : {})
        },
        include: {
          customer: { select: { id: true, name: true, email: true } },
          conversation: { select: { id: true, status: true, createdAt: true } },
          answerer: { select: { id: true, name: true, email: true } },
          emailLogs: {
            orderBy: { createdAt: 'desc' }
          }
        },
        orderBy: [{ createdAt: 'asc' }]
      });
    }
  );
}

async function deliverAnswerEmail(params: {
  storeId: string;
  storeName: string;
  pendingQuestionId: string;
  recipientEmail: string;
  customerName: string;
  question: string;
  orderNumber: string | null;
  answer: string;
}) {
  const subject = params.orderNumber
    ? `Reply from ${params.storeName} regarding Order ${params.orderNumber}`
    : `Reply from ${params.storeName} to your support question`;

  const textBody = [
    `Hello ${params.customerName},`,
    '',
    `Thank you for contacting ${params.storeName}.`,
    '',
    `Your question: ${params.question}`,
    ...(params.orderNumber ? [`Order number: ${params.orderNumber}`] : []),
    '',
    'Store manager reply:',
    params.answer,
    '',
    'Best regards,',
    `${params.storeName} Support Team`
  ].join('\n');

  const emailLog = await withTenantTransaction(
    { storeId: params.storeId, role: 'STORE_MANAGER' },
    async (tx) => {
      return tx.emailLog.create({
        data: {
          storeId: params.storeId,
          pendingQuestionId: params.pendingQuestionId,
          recipientEmail: params.recipientEmail,
          subject,
          status: 'PENDING'
        }
      });
    }
  );

  try {
    const provider = getEmailProvider();
    const sent = await provider.send({
      to: params.recipientEmail,
      subject,
      text: textBody
    });

    return await withTenantTransaction(
      { storeId: params.storeId, role: 'STORE_MANAGER' },
      async (tx) => {
        return tx.emailLog.update({
          where: { id: emailLog.id },
          data: {
            status: 'SENT',
            providerMessageId: sent.providerMessageId,
            acceptedAt: new Date(),
            errorMessage: null
          }
        });
      }
    );
  } catch (err) {
    const errorMessage =
      err instanceof Error ? err.message : 'Unknown email delivery failure';

    return await withTenantTransaction(
      { storeId: params.storeId, role: 'STORE_MANAGER' },
      async (tx) => {
        return tx.emailLog.update({
          where: { id: emailLog.id },
          data: {
            status: 'FAILED',
            errorMessage
          }
        });
      }
    );
  }
}

export async function answerPendingQuestion(params: {
  storeId: string;
  userId: string;
  pendingQuestionId: string;
  answer: string;
}) {
  const existing = await withTenantTransaction(
    { storeId: params.storeId, role: 'STORE_MANAGER', userId: params.userId },
    async (tx) => {
      return tx.pendingQuestion.findFirst({
        where: {
          id: params.pendingQuestionId,
          storeId: params.storeId
        },
        include: {
          customer: true,
          store: true,
          emailLogs: true
        }
      });
    }
  );

  if (!existing) {
    throw new NotFoundError('Pending question not found');
  }

  const alreadySent = existing.emailLogs.some((log) => log.status === 'SENT');

  if (existing.status === 'ANSWERED' && alreadySent) {
    throw new ConflictError(
      'This question has already been answered and emailed to the customer',
      'ALREADY_ANSWERED_AND_SENT'
    );
  }

  const updated = await withTenantTransaction(
    { storeId: params.storeId, role: 'STORE_MANAGER', userId: params.userId },
    async (tx) => {
      const pq = await tx.pendingQuestion.update({
        where: { id: existing.id },
        data: {
          managerAnswer: params.answer,
          answeredBy: params.userId,
          answeredAt: new Date(),
          status: 'ANSWERED'
        }
      });

      await tx.message.create({
        data: {
          storeId: params.storeId,
          conversationId: existing.conversationId,
          senderType: 'MANAGER',
          content: params.answer,
          metadata: { pendingQuestionId: existing.id }
        }
      });

      await recordAuditLog(
        {
          storeId: params.storeId,
          userId: params.userId,
          action: 'PENDING_QUESTION_ANSWERED',
          entityType: 'PENDING_QUESTION',
          entityId: existing.id
        },
        tx
      );

      return pq;
    }
  );

  const emailLog = await deliverAnswerEmail({
    storeId: params.storeId,
    storeName: existing.store.name,
    pendingQuestionId: existing.id,
    recipientEmail: existing.customer.email,
    customerName: existing.customer.name,
    question: existing.question,
    orderNumber: existing.orderNumber,
    answer: params.answer
  });

  return {
    pendingQuestion: updated,
    emailLog
  };
}

export async function retryPendingQuestionEmail(params: {
  storeId: string;
  userId: string;
  pendingQuestionId: string;
}) {
  const existing = await withTenantTransaction(
    { storeId: params.storeId, role: 'STORE_MANAGER', userId: params.userId },
    async (tx) => {
      return tx.pendingQuestion.findFirst({
        where: {
          id: params.pendingQuestionId,
          storeId: params.storeId
        },
        include: {
          customer: true,
          store: true,
          emailLogs: true
        }
      });
    }
  );

  if (!existing) {
    throw new NotFoundError('Pending question not found');
  }

  if (!existing.managerAnswer) {
    throw new AppError(
      'Cannot send email before a manager answer is saved',
      400,
      'NO_ANSWER_YET'
    );
  }

  const alreadySent = existing.emailLogs.some((log) => log.status === 'SENT');

  if (alreadySent) {
    throw new ConflictError(
      'An email for this answered question has already been sent',
      'EMAIL_ALREADY_SENT'
    );
  }

  const emailLog = await deliverAnswerEmail({
    storeId: params.storeId,
    storeName: existing.store.name,
    pendingQuestionId: existing.id,
    recipientEmail: existing.customer.email,
    customerName: existing.customer.name,
    question: existing.question,
    orderNumber: existing.orderNumber,
    answer: existing.managerAnswer
  });

  await recordAuditLog({
    storeId: params.storeId,
    userId: params.userId,
    action: 'PENDING_EMAIL_RETRIED',
    entityType: 'EMAIL_LOG',
    entityId: emailLog.id,
    details: {
      pendingQuestionId: existing.id,
      status: emailLog.status
    }
  });

  return { emailLog };
}

export async function addPendingAnswerToKnowledge(params: {
  storeId: string;
  userId: string;
  pendingQuestionId: string;
  title?: string;
  content?: string;
}) {
  const existing = await withTenantTransaction(
    { storeId: params.storeId, role: 'STORE_MANAGER', userId: params.userId },
    async (tx) => {
      return tx.pendingQuestion.findFirst({
        where: {
          id: params.pendingQuestionId,
          storeId: params.storeId
        }
      });
    }
  );

  if (!existing) {
    throw new NotFoundError('Pending question not found');
  }

  if (!existing.managerAnswer) {
    throw new AppError(
      'Please answer the question before adding it to knowledge',
      400,
      'NO_ANSWER_YET'
    );
  }

  const knowledgeTitle =
    params.title ?? `FAQ: ${existing.question.slice(0, 120)}`;

  const knowledgeContent =
    params.content ??
    `Question: ${existing.question}\nAnswer: ${existing.managerAnswer}`;

  return createTextKnowledge({
    storeId: params.storeId,
    userId: params.userId,
    role: 'STORE_MANAGER',
    title: knowledgeTitle,
    content: knowledgeContent,
    isActive: true
  });
}
