import { Prisma } from '@prisma/client';
import { prisma } from '../../db/prisma';
import { withTenantTransaction } from '../../db/tenantContext';
import { ForbiddenError, NotFoundError } from '../../utils/errors';
import { findOrCreateStoreCustomer } from '../customers/customers.service';
import { formatStoreLocation, getStoreOpenStatus } from '../store-settings/openingHours';
import { FALLBACK_UNAVAILABLE_MESSAGE, getLlmProvider } from './llm.service';
import {
  detectLanguage,
  extractOrderNumber,
  isMedicalOrInjuryQuestion,
  isOrderQuestion,
  isPureGreeting
} from './orderDetector';
import { retrieveStoreSupportContext } from './rag.service';

async function getActiveRetailStoreBySlug(slug: string) {
  const store = await prisma.store.findUnique({
    where: { slug },
    include: { storeHoursExceptions: true }
  });

  if (!store || store.isSystemRecord) {
    throw new NotFoundError('Store chat link not found', 'STORE_NOT_FOUND');
  }
  if (!store.isActive) {
    throw new ForbiddenError('This store chat is currently unavailable', 'STORE_INACTIVE');
  }
  return store;
}

export async function getPublicStoreInfo(slug: string) {
  const store = await getActiveRetailStoreBySlug(slug);
  const openStatus = getStoreOpenStatus(store, store.storeHoursExceptions);
  return {
    id: store.id,
    name: store.name,
    slug: store.slug,
    address: store.address,
    city: store.city,
    timezone: store.timezone,
    openingHours: store.openingHours,
    openStatus
  };
}

export async function startCustomerChat(params: {
  slug: string;
  name: string;
  email: string;
}) {
  const store = await getActiveRetailStoreBySlug(params.slug);
  const openStatus = getStoreOpenStatus(store, store.storeHoursExceptions);
  const customer = await findOrCreateStoreCustomer({
    storeId: store.id,
    name: params.name,
    email: params.email
  });

  const conversation = await withTenantTransaction(
    { storeId: store.id, role: 'PUBLIC_CUSTOMER' },
    async (tx) => {
      return tx.conversation.create({
        data: {
          storeId: store.id,
          customerId: customer.id,
          status: 'OPEN'
        }
      });
    }
  );

  return {
    store: {
      id: store.id,
      name: store.name,
      slug: store.slug,
      address: store.address,
      city: store.city,
      timezone: store.timezone,
      openStatus
    },
    customer: {
      id: customer.id,
      name: customer.name,
      email: customer.email
    },
    conversation: {
      id: conversation.id,
      status: conversation.status,
      createdAt: conversation.createdAt
    },
    messages: []
  };
}

export async function getPublicConversationHistory(params: {
  slug: string;
  conversationId: string;
  customerId: string;
}) {
  const store = await getActiveRetailStoreBySlug(params.slug);
  const openStatus = getStoreOpenStatus(store, store.storeHoursExceptions);

  const conversation = await prisma.conversation.findFirst({
    where: {
      id: params.conversationId,
      storeId: store.id,
      customerId: params.customerId
    },
    include: {
      customer: { select: { id: true, name: true, email: true } },
      messages: { orderBy: { createdAt: 'asc' } }
    }
  });

  if (!conversation) {
    throw new NotFoundError('Conversation not found for this store');
  }

  return {
    store: {
      id: store.id,
      name: store.name,
      slug: store.slug,
      openStatus
    },
    conversation: {
      id: conversation.id,
      status: conversation.status,
      createdAt: conversation.createdAt
    },
    customer: conversation.customer,
    messages: conversation.messages
  };
}

export async function processCustomerMessage(params: {
  slug: string;
  conversationId: string;
  customerId: string;
  message: string;
}) {
  const store = await getActiveRetailStoreBySlug(params.slug);
  const storeStatus = getStoreOpenStatus(store, store.storeHoursExceptions);
  const language = detectLanguage(params.message);

  const conversation = await prisma.conversation.findFirst({
    where: {
      id: params.conversationId,
      storeId: store.id,
      customerId: params.customerId
    },
    include: {
      messages: { orderBy: { createdAt: 'asc' } }
    }
  });

  if (!conversation) {
    throw new NotFoundError('Conversation not found for this store');
  }

  const lastAiMsg = [...conversation.messages]
    .reverse()
    .find((m) => m.senderType === 'AI');
  const lastMeta =
    lastAiMsg?.metadata && typeof lastAiMsg.metadata === 'object'
      ? (lastAiMsg.metadata as Record<string, unknown>)
      : {};

  const awaitingOrderNumber = lastMeta.awaitingOrderNumber === true;
  const pendingOriginalQuestion =
    typeof lastMeta.pendingOriginalQuestion === 'string'
      ? lastMeta.pendingOriginalQuestion
      : params.message;

  // 1. Deterministic Order-Question Workflow (cannot be bypassed by LLM)
  if (awaitingOrderNumber) {
    const extracted = extractOrderNumber(params.message);
    if (!extracted) {
      const askAgain =
        language === 'hi'
          ? 'कृपया अपना मान्य ऑर्डर नंबर साझा करें (उदाहरण: ORD-12345) ताकि हम आपका प्रश्न स्टोर मैनेजर को भेज सकें।'
          : 'Please share a valid order number (for example, ORD-12345) so I can forward your order inquiry to the store manager.';

      return saveTurnAndReturn({
        storeId: store.id,
        conversationId: conversation.id,
        customerMessage: params.message,
        aiContent: askAgain,
        storeStatus,
        metadata: {
          awaitingOrderNumber: true,
          pendingOriginalQuestion,
          language,
          storeOpen: storeStatus.isOpen,
          nextOpeningLabel: storeStatus.nextOpeningLabel
        }
      });
    }

    return createPendingAndSaveTurn({
      storeId: store.id,
      conversationId: conversation.id,
      customerId: params.customerId,
      customerMessage: params.message,
      pendingQuestionText: `${pendingOriginalQuestion} [Order #: ${extracted}]`,
      questionType: 'ORDER',
      orderNumber: extracted,
      storeStatus,
      metadata: {
        questionType: 'ORDER',
        orderNumber: extracted,
        language,
        storeOpen: storeStatus.isOpen,
        nextOpeningLabel: storeStatus.nextOpeningLabel
      }
    });
  }

  if (isOrderQuestion(params.message)) {
    const orderNum = extractOrderNumber(params.message);
    if (!orderNum) {
      const askOrderMsg =
        language === 'hi'
          ? 'मैं आपके ऑर्डर से जुड़े प्रश्न को स्टोर टीम तक पहुँचा सकता हूँ। कृपया अपना ऑर्डर नंबर बताएं।'
          : 'I can forward your order inquiry to the store team. Please provide your order number first.';

      return saveTurnAndReturn({
        storeId: store.id,
        conversationId: conversation.id,
        customerMessage: params.message,
        aiContent: askOrderMsg,
        storeStatus,
        metadata: {
          awaitingOrderNumber: true,
          pendingOriginalQuestion: params.message,
          language,
          storeOpen: storeStatus.isOpen,
          nextOpeningLabel: storeStatus.nextOpeningLabel
        }
      });
    }

    return createPendingAndSaveTurn({
      storeId: store.id,
      conversationId: conversation.id,
      customerId: params.customerId,
      customerMessage: params.message,
      pendingQuestionText: params.message,
      questionType: 'ORDER',
      orderNumber: orderNum,
      storeStatus,
      metadata: {
        questionType: 'ORDER',
        orderNumber: orderNum,
        language,
        storeOpen: storeStatus.isOpen,
        nextOpeningLabel: storeStatus.nextOpeningLabel
      }
    });
  }

  // 2. Medical / Injury advice guard
  if (isMedicalOrInjuryQuestion(params.message)) {
    const medicalRefusal =
      language === 'hi'
        ? 'क्षमा करें, मैं चिकित्सीय या चोट के उपचार की सलाह नहीं दे सकता। कृपया किसी योग्य डॉक्टर या स्वास्थ्य विशेषज्ञ से परामर्श लें।'
        : 'I cannot provide medical or injury treatment advice. Please consult a qualified doctor or healthcare professional.';

    return saveTurnAndReturn({
      storeId: store.id,
      conversationId: conversation.id,
      customerMessage: params.message,
      aiContent: medicalRefusal,
      storeStatus,
      metadata: {
        safetyRefusal: 'MEDICAL',
        language,
        storeOpen: storeStatus.isOpen,
        nextOpeningLabel: storeStatus.nextOpeningLabel
      }
    });
  }

  // 2B. Friendly store-grounded welcome for pure greetings
  if (isPureGreeting(params.message)) {
    const locationPart = formatStoreLocation(store.address, store.city);
    const openLineEn = storeStatus.isOpen
      ? `We are currently open (local time ${storeStatus.currentLocalTime} ${store.timezone}).`
      : `We are currently closed (next opening: ${storeStatus.nextOpeningLabel ?? 'check store schedule'}).`;
    const openLineHi = storeStatus.isOpen
      ? `स्टोर अभी खुला है (स्थानीय समय ${storeStatus.currentLocalTime} ${store.timezone})।`
      : `स्टोर अभी बंद है (अगला खुलने का समय: ${storeStatus.nextOpeningLabel ?? 'स्टोर शेड्यूल देखें'})।`;

    const greetingReply =
      language === 'hi'
        ? `नमस्ते! ${store.name}${locationPart ? ` (${locationPart})` : ''} में आपका स्वागत है। ${openLineHi} आप मुझसे स्टोर के समय, पता, खेल उत्पाद व कीमतों, वर्कशॉप सेवाओं, रिटर्न पॉलिसी या अपने ऑर्डर के बारे में पूछ सकते हैं।`
        : `Hello! Welcome to ${store.name}${locationPart ? ` (${locationPart})` : ''}. ${openLineEn} You can ask me about store opening hours, location, product prices, workshop services, return policies, or your order status.`;

    return saveTurnAndReturn({
      storeId: store.id,
      conversationId: conversation.id,
      customerMessage: params.message,
      aiContent: greetingReply,
      storeStatus,
      metadata: {
        greeting: true,
        language,
        storeOpen: storeStatus.isOpen,
        nextOpeningLabel: storeStatus.nextOpeningLabel
      }
    });
  }

  // 3. RAG Retrieval (Store Lessons -> Store Knowledge/Prices -> Global Knowledge/Prices)
  const retrieval = await retrieveStoreSupportContext({
    storeId: store.id,
    query: params.message
  });

  const llm = getLlmProvider();
  const generated = await llm.generateSupportReply({
    storeName: store.name,
    storeStatus,
    language,
    question: params.message,
    history: conversation.messages.map((m) => ({
      senderType: m.senderType,
      content: m.content
    })),
    retrieval
  });

  if (!generated.canAnswer) {
    return createPendingAndSaveTurn({
      storeId: store.id,
      conversationId: conversation.id,
      customerId: params.customerId,
      customerMessage: params.message,
      pendingQuestionText: params.message,
      questionType: 'GENERAL',
      orderNumber: null,
      storeStatus,
      metadata: {
        fallbackToPending: true,
        language,
        modelUsed: generated.modelUsed,
        storeOpen: storeStatus.isOpen,
        nextOpeningLabel: storeStatus.nextOpeningLabel
      }
    });
  }

  return saveTurnAndReturn({
    storeId: store.id,
    conversationId: conversation.id,
    customerMessage: params.message,
    aiContent: generated.answer,
    storeStatus,
    metadata: {
      language,
      modelUsed: generated.modelUsed,
      usedSourceIds: generated.usedSourceIds,
      lessonHits: retrieval.lessons.map((l) => ({ id: l.id, similarity: l.similarity })),
      storeChunkHits: retrieval.storeChunks.map((c) => ({
        id: c.id,
        knowledgeItemId: c.knowledgeItemId,
        title: c.title,
        similarity: c.similarity
      })),
      globalChunkHits: retrieval.globalChunks.map((c) => ({
        id: c.id,
        knowledgeItemId: c.knowledgeItemId,
        title: c.title,
        similarity: c.similarity
      })),
      storeOpen: storeStatus.isOpen,
      nextOpeningLabel: storeStatus.nextOpeningLabel,
      storeProfileUsed: retrieval.hasStoreProfileMatch
    }
  });
}

async function saveTurnAndReturn(params: {
  storeId: string;
  conversationId: string;
  customerMessage: string;
  aiContent: string;
  storeStatus: ReturnType<typeof getStoreOpenStatus>;
  metadata: Record<string, unknown>;
}) {
  const result = await withTenantTransaction(
    { storeId: params.storeId, role: 'PUBLIC_CUSTOMER' },
    async (tx) => {
      const customerMsg = await tx.message.create({
        data: {
          storeId: params.storeId,
          conversationId: params.conversationId,
          senderType: 'CUSTOMER',
          content: params.customerMessage
        }
      });

      const aiMsg = await tx.message.create({
        data: {
          storeId: params.storeId,
          conversationId: params.conversationId,
          senderType: 'AI',
          content: params.aiContent,
          metadata: params.metadata as Prisma.InputJsonValue
        }
      });

      await tx.conversation.update({
        where: { id: params.conversationId },
        data: { updatedAt: new Date() }
      });

      return { customerMsg, aiMsg };
    }
  );

  return {
    customerMessage: result.customerMsg,
    aiMessage: result.aiMsg,
    storeStatus: params.storeStatus,
    pendingQuestion: null
  };
}

async function createPendingAndSaveTurn(params: {
  storeId: string;
  conversationId: string;
  customerId: string;
  customerMessage: string;
  pendingQuestionText: string;
  questionType: 'GENERAL' | 'ORDER';
  orderNumber: string | null;
  storeStatus: ReturnType<typeof getStoreOpenStatus>;
  metadata: Record<string, unknown>;
}) {
  const result = await withTenantTransaction(
    { storeId: params.storeId, role: 'PUBLIC_CUSTOMER' },
    async (tx) => {
      const customerMsg = await tx.message.create({
        data: {
          storeId: params.storeId,
          conversationId: params.conversationId,
          senderType: 'CUSTOMER',
          content: params.customerMessage
        }
      });

      const pending = await tx.pendingQuestion.create({
        data: {
          storeId: params.storeId,
          conversationId: params.conversationId,
          customerId: params.customerId,
          question: params.pendingQuestionText,
          questionType: params.questionType,
          orderNumber: params.orderNumber,
          status: 'PENDING'
        }
      });

      const aiMsg = await tx.message.create({
        data: {
          storeId: params.storeId,
          conversationId: params.conversationId,
          senderType: 'AI',
          content: FALLBACK_UNAVAILABLE_MESSAGE,
          metadata: {
            ...params.metadata,
            pendingQuestionId: pending.id
          } as Prisma.InputJsonValue
        }
      });

      await tx.conversation.update({
        where: { id: params.conversationId },
        data: { updatedAt: new Date() }
      });

      return { customerMsg, aiMsg, pending };
    }
  );

  return {
    customerMessage: result.customerMsg,
    aiMessage: result.aiMsg,
    storeStatus: params.storeStatus,
    pendingQuestion: result.pending
  };
}
