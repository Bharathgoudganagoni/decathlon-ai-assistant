import crypto from 'crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { env } from '../../src/config/env';
import { disconnectDb, prisma } from '../../src/db/prisma';
import {
  DeterministicFallbackLlmProvider,
  FALLBACK_UNAVAILABLE_MESSAGE,
  setLlmProviderForTesting
} from '../../src/modules/chat/llm.service';
import { setEmailProviderForTesting } from '../../src/modules/email/email.service';
import { setEmbeddingProviderForTesting } from '../../src/modules/embeddings/embeddings.service';
import { buildDeterministicTestEmbedding } from '../../src/modules/embeddings/embeddings.service';
import { DEFAULT_WEEKLY_OPENING_HOURS } from '../../src/modules/store-settings/openingHours';
import { hashPassword } from '../../src/utils/password';

const RUN_ID = crypto.randomUUID().slice(0, 8);
const app = createApp();

function createMinimalValidPdf(text: string): Buffer {
  const safeText = text.replace(/[()\\]/g, '\\$&');
  const streamContent = `BT\n/F1 12 Tf\n72 720 Td\n(${safeText}) Tj\nET`;
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamContent, 'utf8')} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n'
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefStart = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

describe('SportAssist AI Multi-Tenant & E2E Integration Tests', () => {
  let headOfficeId = '';
  let hqAdminId = '';
  let hqToken = '';

  let storeAId = '';
  let storeASlug = `test-store-a-${RUN_ID}`;
  let storeAMgrToken = '';

  let storeBId = '';
  let storeBSlug = `test-store-b-${RUN_ID}`;
  let storeBMgrToken = '';

  let createdGlobalKnowledgeId = '';
  let createdStoreAKnowledgeId = '';
  let createdStoreAPendingId = '';
  let createdStoreAAiMessageId = '';
  let createdStoreAFeedbackId = '';
  let createdStoreALessonId = '';

  const sentEmails: Array<{ to: string; subject: string; text: string }> = [];
  let shouldFailEmail = false;
  const prevThreshold = env.RAG_SIMILARITY_THRESHOLD;
  const prevLessonThreshold = env.RAG_LESSON_SIMILARITY_THRESHOLD;

  beforeAll(async () => {
    env.RAG_SIMILARITY_THRESHOLD = 0.25;
    env.RAG_LESSON_SIMILARITY_THRESHOLD = 0.25;
    setLlmProviderForTesting(new DeterministicFallbackLlmProvider());

    // Use deterministic offline embeddings in test suite so tests are fast and self-contained
    setEmbeddingProviderForTesting({
      embed: async (text) => buildDeterministicTestEmbedding(text, 768),
      embedBatch: async (texts) => texts.map((t) => buildDeterministicTestEmbedding(t, 768))
    });

    setEmailProviderForTesting({
      send: async (payload) => {
        if (shouldFailEmail) {
          throw new Error('Simulated SMTP/Resend outage');
        }
        sentEmails.push(payload);
        return { providerMessageId: `test-msg-${sentEmails.length}` };
      }
    });

    // Ensure Head Office exists (reuse existing if present)
    let hq = await prisma.store.findFirst({
      where: { OR: [{ isSystemRecord: true }, { slug: 'head-office' }] }
    });
    if (!hq) {
      hq = await prisma.store.create({
        data: {
          name: 'SportAssist Head Office',
          slug: 'head-office',
          timezone: 'Asia/Kolkata',
          openingHours: DEFAULT_WEEKLY_OPENING_HOURS as any,
          isSystemRecord: true,
          isActive: true
        }
      });
    }
    headOfficeId = hq.id;

    const hqEmail = `hq-test-${RUN_ID}@sportassist.test`;
    const hqAdmin = await prisma.user.create({
      data: {
        storeId: headOfficeId,
        name: 'Test HQ Admin',
        email: hqEmail,
        passwordHash: await hashPassword('StrongPass123!'),
        role: 'HQ_ADMIN',
        isActive: true
      }
    });
    hqAdminId = hqAdmin.id;

    const loginRes = await request(app).post('/api/auth/login').send({
      email: hqEmail,
      password: 'StrongPass123!'
    });
    expect(loginRes.status).toBe(200);
    hqToken = loginRes.body.accessToken;
  });

  afterAll(async () => {
    env.RAG_SIMILARITY_THRESHOLD = prevThreshold;
    env.RAG_LESSON_SIMILARITY_THRESHOLD = prevLessonThreshold;
    setLlmProviderForTesting(null);
    setEmbeddingProviderForTesting(null);
    setEmailProviderForTesting(null);

    // Clean up ONLY test records created during this run
    const testStoreIds = [storeAId, storeBId].filter(Boolean);
    if (createdGlobalKnowledgeId) {
      await prisma.knowledgeItem.deleteMany({ where: { id: createdGlobalKnowledgeId } });
    }
    if (testStoreIds.length > 0) {
      await prisma.emailLog.deleteMany({ where: { storeId: { in: testStoreIds } } });
      await prisma.lesson.deleteMany({ where: { storeId: { in: testStoreIds } } });
      await prisma.answerFeedback.deleteMany({ where: { storeId: { in: testStoreIds } } });
      await prisma.pendingQuestion.deleteMany({ where: { storeId: { in: testStoreIds } } });
      await prisma.message.deleteMany({ where: { storeId: { in: testStoreIds } } });
      await prisma.conversation.deleteMany({ where: { storeId: { in: testStoreIds } } });
      await prisma.customer.deleteMany({ where: { storeId: { in: testStoreIds } } });
      await prisma.knowledgeItem.deleteMany({ where: { storeId: { in: testStoreIds } } });
      await prisma.storeHoursException.deleteMany({ where: { storeId: { in: testStoreIds } } });
      await prisma.auditLog.deleteMany({ where: { storeId: { in: testStoreIds } } });
      await prisma.refreshToken.deleteMany({ where: { storeId: { in: testStoreIds } } });
      await prisma.user.deleteMany({ where: { storeId: { in: testStoreIds } } });
      await prisma.store.deleteMany({ where: { id: { in: testStoreIds } } });
    }
    if (hqAdminId) {
      await prisma.auditLog.deleteMany({ where: { userId: hqAdminId } });
      await prisma.refreshToken.deleteMany({ where: { userId: hqAdminId } });
      await prisma.user.deleteMany({ where: { id: hqAdminId } });
    }

    await disconnectDb();
  });

  it('1-3. Authentication, HQ Admin store/manager creation, and RBAC enforcement', async () => {
    // HQ creates Store A and Store B
    const resA = await request(app)
      .post('/api/stores')
      .set('Authorization', `Bearer ${hqToken}`)
      .send({
        name: `Store A ${RUN_ID}`,
        slug: storeASlug,
        city: 'Hyderabad',
        timezone: 'Asia/Kolkata'
      });
    expect(resA.status).toBe(201);
    storeAId = resA.body.store.id;

    const resB = await request(app)
      .post('/api/stores')
      .set('Authorization', `Bearer ${hqToken}`)
      .send({
        name: `Store B ${RUN_ID}`,
        slug: storeBSlug,
        city: 'Pune',
        timezone: 'Asia/Kolkata'
      });
    expect(resB.status).toBe(201);
    storeBId = resB.body.store.id;

    // HQ Admin can list all retail stores, while Head Office (system store) stays excluded
    const storesListRes = await request(app)
      .get('/api/stores')
      .set('Authorization', `Bearer ${hqToken}`);
    expect(storesListRes.status).toBe(200);
    const listedStores = storesListRes.body.stores as Array<{ id: string; isSystemRecord: boolean; isActive: boolean }>;
    expect(listedStores.some((s) => s.id === storeAId && s.isActive && !s.isSystemRecord)).toBe(true);
    expect(listedStores.some((s) => s.id === storeBId && s.isActive && !s.isSystemRecord)).toBe(true);
    expect(listedStores.some((s) => s.id === headOfficeId || s.isSystemRecord)).toBe(false);

    // Store Managers cannot be assigned to Head Office system store
    const headOfficeMgrAttempt = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${hqToken}`)
      .send({
        storeId: headOfficeId,
        name: 'Invalid HQ Manager',
        email: `invalid-hq-mgr-${RUN_ID}@sportassist.test`,
        password: 'ManagerPass123!'
      });
    expect(headOfficeMgrAttempt.status).toBe(400);
    expect(headOfficeMgrAttempt.body.error?.code).toBe('INVALID_STORE');

    // HQ creates Manager A and Manager B
    const mgrAEmail = `mgr-a-${RUN_ID}@sportassist.test`;
    const mgrBEmail = `mgr-b-${RUN_ID}@sportassist.test`;

    const mARes = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${hqToken}`)
      .send({
        storeId: storeAId,
        name: 'Manager A',
        email: mgrAEmail,
        password: 'ManagerPass123!'
      });
    expect(mARes.status).toBe(201);

    const mBRes = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${hqToken}`)
      .send({
        storeId: storeBId,
        name: 'Manager B',
        email: mgrBEmail,
        password: 'ManagerPass123!'
      });
    expect(mBRes.status).toBe(201);

    // Invalid password fails
    const badLogin = await request(app).post('/api/auth/login').send({
      email: mgrAEmail,
      password: 'WrongPassword!'
    });
    expect(badLogin.status).toBe(401);

    // Login Manager A & Manager B
    const loginA = await request(app).post('/api/auth/login').send({
      email: mgrAEmail,
      password: 'ManagerPass123!'
    });
    expect(loginA.status).toBe(200);
    storeAMgrToken = loginA.body.accessToken;

    // Refresh token rotation works
    const refreshRes = await request(app)
      .post('/api/auth/refresh')
      .send({ refreshToken: loginA.body.refreshToken });
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.accessToken).toBeTruthy();

    const loginB = await request(app).post('/api/auth/login').send({
      email: mgrBEmail,
      password: 'ManagerPass123!'
    });
    expect(loginB.status).toBe(200);
    storeBMgrToken = loginB.body.accessToken;

    // Store Manager cannot access HQ Admin routes
    const forbiddenStoreCreate = await request(app)
      .post('/api/stores')
      .set('Authorization', `Bearer ${storeAMgrToken}`)
      .send({ name: 'Unauthorized Store', slug: `unauth-${RUN_ID}`, timezone: 'Asia/Kolkata' });
    expect(forbiddenStoreCreate.status).toBe(403);

    const forbiddenStoresList = await request(app)
      .get('/api/stores')
      .set('Authorization', `Bearer ${storeAMgrToken}`);
    expect(forbiddenStoresList.status).toBe(403);
  });

  it('4 & 12. Knowledge upload (Text, PDF, Price List) & Store A cannot read/modify/delete Store B data', async () => {
    // HQ adds Global knowledge
    const globalRes = await request(app)
      .post('/api/knowledge/text')
      .set('Authorization', `Bearer ${hqToken}`)
      .send({
        title: 'Global Return Policy',
        content: 'Global Head Office return policy allows returns within 30 days with receipt.'
      });
    expect(globalRes.status).toBe(201);
    createdGlobalKnowledgeId = globalRes.body.item.id;

    // Store A adds Store-specific override knowledge
    const storeAKb = await request(app)
      .post('/api/knowledge/text')
      .set('Authorization', `Bearer ${storeAMgrToken}`)
      .send({
        title: 'Hyderabad Store Return Policy',
        content: 'Store A Hyderabad return policy allows exchanges within 90 days for loyalty members.'
      });
    expect(storeAKb.status).toBe(201);
    createdStoreAKnowledgeId = storeAKb.body.item.id;

    // Store A uploads Price List (including 1 active and 1 expired entry)
    const csvContent = [
      'product_name,sku,price,currency,valid_from,valid_until',
      'Quechua MH100 Tent,Q-MH100,4999,INR,2025-01-01,2030-01-01',
      'Expired Promo Bag,E-999,199,INR,2020-01-01,2021-01-01'
    ].join('\n');
    const priceRes = await request(app)
      .post('/api/knowledge/price-list')
      .set('Authorization', `Bearer ${storeAMgrToken}`)
      .field('title', 'Camping Price List')
      .attach('file', Buffer.from(csvContent, 'utf8'), {
        filename: 'camping.csv',
        contentType: 'text/csv'
      });
    expect(priceRes.status).toBe(201);
    expect(priceRes.body.item.priceListEntries).toHaveLength(2);

    // Valid PDF upload, text extraction, chunking, and deletion
    const validPdfBuf = createMinimalValidPdf(
      'Store A provides free badminton racket stringing labor with string purchase.'
    );
    const validPdfRes = await request(app)
      .post('/api/knowledge/pdf')
      .set('Authorization', `Bearer ${storeAMgrToken}`)
      .field('title', 'Workshop Stringing PDF')
      .attach('file', validPdfBuf, {
        filename: 'workshop.pdf',
        contentType: 'application/pdf'
      });
    expect(validPdfRes.status).toBe(201);
    expect(validPdfRes.body.item.processingStatus).toBe('COMPLETED');
    expect(validPdfRes.body.item.content).toContain('badminton racket stringing');

    const delPdfRes = await request(app)
      .delete(`/api/knowledge/${validPdfRes.body.item.id}`)
      .set('Authorization', `Bearer ${storeAMgrToken}`);
    expect(delPdfRes.status).toBe(200);

    // Invalid PDF upload is rejected cleanly
    const badPdf = await request(app)
      .post('/api/knowledge/pdf')
      .set('Authorization', `Bearer ${storeAMgrToken}`)
      .field('title', 'Bad PDF')
      .attach('file', Buffer.from('not-a-pdf', 'utf8'), {
        filename: 'fake.pdf',
        contentType: 'application/pdf'
      });
    expect(badPdf.status).toBe(400);

    // Store B CANNOT read, update, or delete Store A's knowledge item
    const readCross = await request(app)
      .get(`/api/knowledge/${createdStoreAKnowledgeId}`)
      .set('Authorization', `Bearer ${storeBMgrToken}`);
    expect(readCross.status).toBe(403);

    const patchCross = await request(app)
      .patch(`/api/knowledge/${createdStoreAKnowledgeId}`)
      .set('Authorization', `Bearer ${storeBMgrToken}`)
      .send({ title: 'Hacked Title' });
    expect(patchCross.status).toBe(403);

    const deleteCross = await request(app)
      .delete(`/api/knowledge/${createdStoreAKnowledgeId}`)
      .set('Authorization', `Bearer ${storeBMgrToken}`);
    expect(deleteCross.status).toBe(403);
  });

  it('6, 7, 8, 13. Store precedence over global, order number requirement, and missing knowledge pending flow', async () => {
    // Start chat in Store A
    const startA = await request(app)
      .post(`/api/public/chat/${storeASlug}/start`)
      .send({ name: 'Riya', email: 'riya@example.com' });
    expect(startA.status).toBe(201);
    const convAId = startA.body.conversation.id;
    const custAId = startA.body.customer.id;

    // Start chat in Store B
    const startB = await request(app)
      .post(`/api/public/chat/${storeBSlug}/start`)
      .send({ name: 'Karan', email: 'karan@example.com' });
    expect(startB.status).toBe(201);
    const convBId = startB.body.conversation.id;
    const custBId = startB.body.customer.id;

    // 6. Store knowledge takes precedence over Global knowledge
    const qStoreA = await request(app)
      .post(`/api/public/chat/${storeASlug}/message`)
      .send({
        conversationId: convAId,
        customerId: custAId,
        message: 'What is your return policy?'
      });
    expect(qStoreA.status).toBe(201);
    expect(qStoreA.body.aiMessage.content).toContain('90 days');
    createdStoreAAiMessageId = qStoreA.body.aiMessage.id;

    const qStoreB = await request(app)
      .post(`/api/public/chat/${storeBSlug}/message`)
      .send({
        conversationId: convBId,
        customerId: custBId,
        message: 'What is your return policy?'
      });
    expect(qStoreB.status).toBe(201);
    expect(qStoreB.body.aiMessage.content).toContain('30 days');

    // 8 & 13. Missing knowledge triggers exact fallback & creates pending question
    const qUnknown = await request(app)
      .post(`/api/public/chat/${storeASlug}/message`)
      .send({
        conversationId: convAId,
        customerId: custAId,
        message: 'Do you offer custom carbon ski boot molding with thermal laser fitting?'
      });
    expect(qUnknown.status).toBe(201);
    expect(qUnknown.body.aiMessage.content).toBe(FALLBACK_UNAVAILABLE_MESSAGE);
    expect(qUnknown.body.pendingQuestion).toBeTruthy();
    createdStoreAPendingId = qUnknown.body.pendingQuestion.id;

    // 7. Order question without order number asks for order number & creates NO pending question yet
    const qOrderNoNum = await request(app)
      .post(`/api/public/chat/${storeASlug}/message`)
      .send({
        conversationId: convAId,
        customerId: custAId,
        message: 'Where is my order right now?'
      });
    expect(qOrderNoNum.status).toBe(201);
    expect(qOrderNoNum.body.pendingQuestion).toBeNull();
    expect(qOrderNoNum.body.aiMessage.content.toLowerCase()).toContain('order number');

    // Provide order number -> now creates ORDER pending question with orderNumber
    const qOrderWithNum = await request(app)
      .post(`/api/public/chat/${storeASlug}/message`)
      .send({
        conversationId: convAId,
        customerId: custAId,
        message: 'ORD-77441'
      });
    expect(qOrderWithNum.status).toBe(201);
    expect(qOrderWithNum.body.aiMessage.content).toBe(FALLBACK_UNAVAILABLE_MESSAGE);
    expect(qOrderWithNum.body.pendingQuestion).toBeTruthy();
    expect(qOrderWithNum.body.pendingQuestion.questionType).toBe('ORDER');
    expect(qOrderWithNum.body.pendingQuestion.orderNumber).toBe('ORD-77441');

    // Store B cannot view Store A's conversations or pending questions
    const crossConv = await request(app)
      .get(`/api/conversations/${convAId}`)
      .set('Authorization', `Bearer ${storeBMgrToken}`);
    expect(crossConv.status).toBe(404);
  });

  it('5, 9, 10. Good/Bad feedback, lesson creation, lesson store isolation, and retest', async () => {
    // Store A marks AI message as BAD and creates a lesson
    const fbRes = await request(app)
      .post('/api/feedback')
      .set('Authorization', `Bearer ${storeAMgrToken}`)
      .send({
        messageId: createdStoreAAiMessageId,
        rating: 'BAD',
        correction: 'Store A Hyderabad offers 120-day exchanges for Decathlon All-Access members.',
        createLesson: true
      });
    expect(fbRes.status).toBe(201);
    createdStoreAFeedbackId = fbRes.body.feedback.id;
    createdStoreALessonId = fbRes.body.lesson.id;

    // Retest lesson question in Store A -> uses new lesson
    const retestRes = await request(app)
      .post(`/api/lessons/${createdStoreALessonId}/retest`)
      .set('Authorization', `Bearer ${storeAMgrToken}`);
    expect(retestRes.status).toBe(200);
    expect(retestRes.body.updatedAnswer).toContain('120-day exchanges');

    // Store B CANNOT see or retest Store A's lesson, and Store A's lesson NEVER appears in Store B chat
    const crossLesson = await request(app)
      .post(`/api/lessons/${createdStoreALessonId}/retest`)
      .set('Authorization', `Bearer ${storeBMgrToken}`);
    expect([403, 404]).toContain(crossLesson.status);

    const startB2 = await request(app)
      .post(`/api/public/chat/${storeBSlug}/start`)
      .send({ name: 'Meera', email: 'meera@example.com' });
    const qStoreB = await request(app)
      .post(`/api/public/chat/${storeBSlug}/message`)
      .send({
        conversationId: startB2.body.conversation.id,
        customerId: startB2.body.customer.id,
        message: 'What is your return policy?'
      });
    expect(qStoreB.status).toBe(201);
    expect(qStoreB.body.aiMessage.content).not.toContain('120-day');
    expect(qStoreB.body.aiMessage.content).toContain('30 days');
  });

  it('11. Email failures are logged and retry works without duplicate emails', async () => {
    shouldFailEmail = true;
    const failAnswerRes = await request(app)
      .post(`/api/pending/${createdStoreAPendingId}/answer`)
      .set('Authorization', `Bearer ${storeAMgrToken}`)
      .send({ answer: 'Yes, we offer custom ski boot fitting on weekends.' });
    expect(failAnswerRes.status).toBe(200);
    expect(failAnswerRes.body.emailLog.status).toBe('FAILED');
    expect(failAnswerRes.body.emailLog.errorMessage).toContain('Simulated SMTP/Resend outage');

    // Retry when provider recovers
    shouldFailEmail = false;
    const retryRes = await request(app)
      .post(`/api/pending/${createdStoreAPendingId}/retry-email`)
      .set('Authorization', `Bearer ${storeAMgrToken}`);
    expect(retryRes.status).toBe(200);
    expect(retryRes.body.emailLog.status).toBe('SENT');

    // Second retry refuses duplicate email
    const dupRetry = await request(app)
      .post(`/api/pending/${createdStoreAPendingId}/retry-email`)
      .set('Authorization', `Bearer ${storeAMgrToken}`);
    expect(dupRetry.status).toBe(409);

    // One-click add to knowledge succeeds
    const addKbRes = await request(app)
      .post(`/api/pending/${createdStoreAPendingId}/add-to-knowledge`)
      .set('Authorization', `Bearer ${storeAMgrToken}`)
      .send({});
    expect(addKbRes.status).toBe(201);
  });

  it('14. Store closed-hours behavior returns closed status & next opening time', async () => {
    // Mark today as a closed holiday in Store A's local timezone
    const storeInfo = await request(app).get(`/api/public/stores/${storeASlug}`);
    const localDate = storeInfo.body.store.openStatus.currentLocalDate;

    const exRes = await request(app)
      .post('/api/store-settings/exceptions')
      .set('Authorization', `Bearer ${storeAMgrToken}`)
      .send({
        exceptionDate: localDate,
        isClosed: true,
        reason: 'Maintenance Holiday'
      });
    expect(exRes.status).toBe(201);

    const closedInfo = await request(app).get(`/api/public/stores/${storeASlug}`);
    expect(closedInfo.status).toBe(200);
    expect(closedInfo.body.store.openStatus.isOpen).toBe(false);
    expect(closedInfo.body.store.openStatus.nextOpeningLabel).toBeTruthy();

    // Customer can still ask a question while store is closed and gets closed notice + next opening
    const startClosed = await request(app)
      .post(`/api/public/chat/${storeASlug}/start`)
      .send({ name: 'Vikram', email: 'vikram@example.com' });
    const closedMsg = await request(app)
      .post(`/api/public/chat/${storeASlug}/message`)
      .send({
        conversationId: startClosed.body.conversation.id,
        customerId: startClosed.body.customer.id,
        message: 'What is the price of Quechua MH100 Tent?'
      });
    expect(closedMsg.status).toBe(201);
    expect(closedMsg.body.storeStatus.isOpen).toBe(false);
    expect(closedMsg.body.aiMessage.content.toLowerCase()).toContain('closed');
    expect(closedMsg.body.aiMessage.content).toContain('4999');
  });

  it('Analytics endpoints return live metrics for HQ Admin and Store Manager', async () => {
    const hqAnalytics = await request(app)
      .get('/api/analytics/hq')
      .set('Authorization', `Bearer ${hqToken}`);
    expect(hqAnalytics.status).toBe(200);
    expect(hqAnalytics.body.summary.totalStores).toBeGreaterThanOrEqual(2);

    const storeAnalytics = await request(app)
      .get('/api/analytics/store')
      .set('Authorization', `Bearer ${storeAMgrToken}`);
    expect(storeAnalytics.status).toBe(200);
    expect(storeAnalytics.body.summary.totalConversations).toBeGreaterThanOrEqual(1);
    expect(storeAnalytics.body.summary.badFeedback).toBeGreaterThanOrEqual(1);
  });

  it('Hindi language support, medical guard, expired prices, and cross-store pending/feedback/lesson isolation', async () => {
    const startA = await request(app)
      .post(`/api/public/chat/${storeASlug}/start`)
      .send({ name: 'Ananya', email: 'ananya@example.com' });
    const convA = startA.body.conversation.id;
    const custA = startA.body.customer.id;

    // Hindi query -> Hindi reply
    const hindiRes = await request(app)
      .post(`/api/public/chat/${storeASlug}/message`)
      .send({
        conversationId: convA,
        customerId: custA,
        message: 'Quechua MH100 Tent की कीमत क्या है?'
      });
    expect(hindiRes.status).toBe(201);
    expect(hindiRes.body.aiMessage.content).toMatch(/[\u0900-\u097F]/);
    expect(hindiRes.body.aiMessage.content).toContain('4999');

    // Medical / injury question refused safely
    const medRes = await request(app)
      .post(`/api/public/chat/${storeASlug}/message`)
      .send({
        conversationId: convA,
        customerId: custA,
        message: 'How should I treat my sprain injury and take medication?'
      });
    expect(medRes.status).toBe(201);
    expect(medRes.body.aiMessage.content.toLowerCase()).toContain('cannot provide medical');

    // Expired price entry must NOT be surfaced as current
    const expiredPriceRes = await request(app)
      .post(`/api/public/chat/${storeASlug}/message`)
      .send({
        conversationId: convA,
        customerId: custA,
        message: 'What is the price of Expired Promo Bag?'
      });
    expect(expiredPriceRes.status).toBe(201);
    expect(expiredPriceRes.body.aiMessage.content).toBe(FALLBACK_UNAVAILABLE_MESSAGE);
    expect(expiredPriceRes.body.aiMessage.content).not.toContain('199');

    // Store B cannot submit feedback on Store A's AI message or create lesson from Store A's feedback
    const crossFb = await request(app)
      .post('/api/feedback')
      .set('Authorization', `Bearer ${storeBMgrToken}`)
      .send({ messageId: createdStoreAAiMessageId, rating: 'GOOD' });
    expect([403, 404]).toContain(crossFb.status);

    const crossLesson = await request(app)
      .post('/api/lessons')
      .set('Authorization', `Bearer ${storeBMgrToken}`)
      .send({
        sourceFeedbackId: createdStoreAFeedbackId,
        correctedAnswer: 'Cross store hijack'
      });
    expect([403, 404]).toContain(crossLesson.status);

    // Store B cannot answer Store A's pending question
    const crossPending = await request(app)
      .post(`/api/pending/${createdStoreAPendingId}/answer`)
      .set('Authorization', `Bearer ${storeBMgrToken}`)
      .send({ answer: 'Unauthorized reply' });
    expect([403, 404]).toContain(crossPending.status);
  });

  it('Store DB profile retrieval, greeting welcome, Hindi category price matching, and catalog overview', async () => {
    const startB = await request(app)
      .post(`/api/public/chat/${storeBSlug}/start`)
      .send({ name: 'Dev', email: 'dev@example.com' });
    expect(startB.status).toBe(201);
    const convB = startB.body.conversation.id;
    const custB = startB.body.customer.id;

    // Pure greeting welcomes user with store details without creating a pending question
    const greetRes = await request(app)
      .post(`/api/public/chat/${storeBSlug}/message`)
      .send({ conversationId: convB, customerId: custB, message: 'hi' });
    expect(greetRes.status).toBe(201);
    expect(greetRes.body.pendingQuestion).toBeNull();
    expect(greetRes.body.aiMessage.content).toContain(`Store B ${RUN_ID}`);

    // Real store profile (city + weekly opening hours) comes directly from DB without needing KB upload
    const detailsRes = await request(app)
      .post(`/api/public/chat/${storeBSlug}/message`)
      .send({
        conversationId: convB,
        customerId: custB,
        message: 'Where is your store located and what are your opening hours?'
      });
    expect(detailsRes.status).toBe(201);
    expect(detailsRes.body.pendingQuestion).toBeNull();
    expect(detailsRes.body.aiMessage.content).toContain('Pune');
    expect(detailsRes.body.aiMessage.content).toContain('10:00 AM - 9:00 PM');

    // Broad catalog overview and Hindi synonym price lookup retrieve active non-expired DB prices only
    const startA2 = await request(app)
      .post(`/api/public/chat/${storeASlug}/start`)
      .send({ name: 'Neha', email: 'neha@example.com' });
    const convA2 = startA2.body.conversation.id;
    const custA2 = startA2.body.customer.id;

    const catalogRes = await request(app)
      .post(`/api/public/chat/${storeASlug}/message`)
      .send({
        conversationId: convA2,
        customerId: custA2,
        message: 'What products do you sell and show me your price list?'
      });
    expect(catalogRes.status).toBe(201);
    expect(catalogRes.body.aiMessage.content).toContain('Quechua MH100 Tent');
    expect(catalogRes.body.aiMessage.content).not.toContain('Expired Promo Bag');

    const hindiSynonymRes = await request(app)
      .post(`/api/public/chat/${storeASlug}/message`)
      .send({
        conversationId: convA2,
        customerId: custA2,
        message: 'टेंट की कीमत क्या है?'
      });
    expect(hindiSynonymRes.status).toBe(201);
    expect(hindiSynonymRes.body.aiMessage.content).toContain('4999');
  });
});
