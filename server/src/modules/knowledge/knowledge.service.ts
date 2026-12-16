import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../../db/prisma';
import { withTenantTransaction } from '../../db/tenantContext';
import { AppError, ForbiddenError, NotFoundError } from '../../utils/errors';
import { recordAuditLog } from '../audit/audit.service';
import { getEmbeddingProvider, toPgVectorLiteral } from '../embeddings/embeddings.service';
import {
  chunkText,
  extractPdfText,
  formatPriceEntriesAsText,
  ParsedPriceListEntry,
  parsePriceListBufferOrText
} from './documentParser';
import { getFileStorageProvider } from './storage.service';

export type KnowledgeScope = 'STORE' | 'GLOBAL';

async function insertChunksWithEmbeddings(
  tx: Prisma.TransactionClient,
  storeId: string,
  knowledgeItemId: string,
  title: string,
  textContent: string
): Promise<number> {
  const chunks = chunkText(`${title}\n\n${textContent}`);
  if (chunks.length === 0) return 0;

  const embedder = getEmbeddingProvider();
  const vectors = await embedder.embedBatch(chunks, 'RETRIEVAL_DOCUMENT');

  for (let i = 0; i < chunks.length; i++) {
    const vecLiteral = toPgVectorLiteral(vectors[i]);
    const chunkId = crypto.randomUUID();
    await tx.$executeRaw`
      INSERT INTO knowledge_chunks (id, store_id, knowledge_item_id, chunk_text, embedding, chunk_index)
      VALUES (${chunkId}::uuid, ${storeId}::uuid, ${knowledgeItemId}::uuid, ${chunks[i]}, ${vecLiteral}::vector, ${i})
    `;
  }

  return chunks.length;
}

export async function listKnowledgeItems(params: {
  storeId: string;
  role: 'HQ_ADMIN' | 'STORE_MANAGER';
  scopeFilter?: KnowledgeScope;
  typeFilter?: 'TEXT' | 'PDF' | 'PRICE_LIST';
  activeFilter?: boolean;
  search?: string;
  includeGlobalForStore?: boolean;
}) {
  const where: Prisma.KnowledgeItemWhereInput = {};

  if (params.role === 'HQ_ADMIN') {
    // HQ Admin manages GLOBAL knowledge belonging to Head Office
    where.storeId = params.storeId;
    where.scope = 'GLOBAL';
  } else {
    if (params.includeGlobalForStore) {
      where.OR = [
        { storeId: params.storeId, scope: 'STORE' },
        { scope: 'GLOBAL', isActive: true }
      ];
    } else {
      where.storeId = params.storeId;
      where.scope = 'STORE';
    }
  }

  if (params.typeFilter) {
    where.type = params.typeFilter;
  }
  if (params.activeFilter !== undefined) {
    where.isActive = params.activeFilter;
  }
  if (params.search) {
    where.AND = [
      {
        OR: [
          { title: { contains: params.search, mode: 'insensitive' } },
          { content: { contains: params.search, mode: 'insensitive' } },
          { originalFilename: { contains: params.search, mode: 'insensitive' } }
        ]
      }
    ];
  }

  return prisma.knowledgeItem.findMany({
    where,
    include: {
      creator: { select: { id: true, name: true, email: true } },
      _count: { select: { chunks: true, priceListEntries: true } }
    },
    orderBy: [{ updatedAt: 'desc' }]
  });
}

export async function getKnowledgeItemDetail(params: {
  id: string;
  storeId: string;
  role: 'HQ_ADMIN' | 'STORE_MANAGER';
}) {
  const item = await prisma.knowledgeItem.findUnique({
    where: { id: params.id },
    include: {
      creator: { select: { id: true, name: true, email: true } },
      priceListEntries: { orderBy: { productName: 'asc' } },
      chunks: {
        select: { id: true, chunkIndex: true, chunkText: true, createdAt: true },
        orderBy: { chunkIndex: 'asc' }
      }
    }
  });

  if (!item) {
    throw new NotFoundError('Knowledge item not found');
  }

  if (params.role === 'STORE_MANAGER') {
    const canRead = item.storeId === params.storeId || (item.scope === 'GLOBAL' && item.isActive);
    if (!canRead) {
      throw new ForbiddenError('Cannot access another store knowledge item');
    }
  } else if (item.storeId !== params.storeId) {
    throw new ForbiddenError('HQ Admin knowledge endpoint only manages global knowledge');
  }

  return item;
}

export async function createTextKnowledge(params: {
  storeId: string;
  userId: string;
  role: 'HQ_ADMIN' | 'STORE_MANAGER';
  title: string;
  content: string;
  isActive?: boolean;
}) {
  const scope: KnowledgeScope = params.role === 'HQ_ADMIN' ? 'GLOBAL' : 'STORE';

  // Generate chunks & embeddings before DB write or inside transaction
  return withTenantTransaction(
    { storeId: params.storeId, role: params.role, userId: params.userId },
    async (tx) => {
      const item = await tx.knowledgeItem.create({
        data: {
          storeId: params.storeId,
          title: params.title,
          type: 'TEXT',
          scope,
          content: params.content,
          isActive: params.isActive ?? true,
          processingStatus: 'PROCESSING',
          createdBy: params.userId
        }
      });

      try {
        await insertChunksWithEmbeddings(tx, params.storeId, item.id, params.title, params.content);
        const completed = await tx.knowledgeItem.update({
          where: { id: item.id },
          data: { processingStatus: 'COMPLETED', processingError: null },
          include: { _count: { select: { chunks: true, priceListEntries: true } } }
        });

        await recordAuditLog(
          {
            storeId: params.storeId,
            userId: params.userId,
            action: 'KNOWLEDGE_CREATED',
            entityType: 'KNOWLEDGE_ITEM',
            entityId: item.id,
            details: { type: 'TEXT', scope, title: params.title }
          },
          tx
        );

        return completed;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Embedding generation failed';
        throw new AppError(`Failed to process knowledge embeddings: ${msg}`, 500, 'EMBEDDING_FAILED');
      }
    }
  );
}

export async function createPdfKnowledge(params: {
  storeId: string;
  userId: string;
  role: 'HQ_ADMIN' | 'STORE_MANAGER';
  title: string;
  file: Express.Multer.File;
  isActive?: boolean;
}) {
  const scope: KnowledgeScope = params.role === 'HQ_ADMIN' ? 'GLOBAL' : 'STORE';
  const storage = getFileStorageProvider();
  const stored = await storage.save({
    storeId: params.storeId,
    originalFilename: params.file.originalname,
    buffer: params.file.buffer
  });

  // Create item in PROCESSING state first so failures can be tracked in PostgreSQL
  const initialItem = await withTenantTransaction(
    { storeId: params.storeId, role: params.role, userId: params.userId },
    async (tx) => {
      return tx.knowledgeItem.create({
        data: {
          storeId: params.storeId,
          title: params.title,
          type: 'PDF',
          scope,
          filePath: stored.storageKey,
          originalFilename: params.file.originalname,
          mimeType: params.file.mimetype,
          isActive: params.isActive ?? true,
          processingStatus: 'PROCESSING',
          createdBy: params.userId
        }
      });
    }
  );

  try {
    const extractedText = await extractPdfText(params.file.buffer);

    return await withTenantTransaction(
      { storeId: params.storeId, role: params.role, userId: params.userId },
      async (tx) => {
        await insertChunksWithEmbeddings(tx, params.storeId, initialItem.id, params.title, extractedText);
        const completed = await tx.knowledgeItem.update({
          where: { id: initialItem.id },
          data: {
            content: extractedText,
            processingStatus: 'COMPLETED',
            processingError: null
          },
          include: { _count: { select: { chunks: true, priceListEntries: true } } }
        });

        await recordAuditLog(
          {
            storeId: params.storeId,
            userId: params.userId,
            action: 'KNOWLEDGE_PDF_UPLOADED',
            entityType: 'KNOWLEDGE_ITEM',
            entityId: initialItem.id,
            details: { filename: params.file.originalname, scope }
          },
          tx
        );

        return completed;
      }
    );
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'PDF processing failed';
    await withTenantTransaction(
      { storeId: params.storeId, role: params.role, userId: params.userId },
      async (tx) => {
        await tx.knowledgeItem.update({
          where: { id: initialItem.id },
          data: {
            processingStatus: 'FAILED',
            processingError: errMsg
          }
        });
      }
    );
    throw err;
  }
}

export async function createPriceListKnowledge(params: {
  storeId: string;
  userId: string;
  role: 'HQ_ADMIN' | 'STORE_MANAGER';
  title: string;
  isActive?: boolean;
  file?: Express.Multer.File;
  entries?: ParsedPriceListEntry[];
}) {
  const scope: KnowledgeScope = params.role === 'HQ_ADMIN' ? 'GLOBAL' : 'STORE';

  let parsedEntries: ParsedPriceListEntry[];
  let storageKey: string | null = null;

  if (params.file) {
    parsedEntries = parsePriceListBufferOrText(
      params.file.buffer.toString('utf8'),
      params.file.originalname
    );
    const storage = getFileStorageProvider();
    const stored = await storage.save({
      storeId: params.storeId,
      originalFilename: params.file.originalname,
      buffer: params.file.buffer
    });
    storageKey = stored.storageKey;
  } else if (params.entries && params.entries.length > 0) {
    parsedEntries = params.entries;
  } else {
    throw new AppError('Provide either a CSV/JSON price list file or entries array', 400, 'INVALID_PRICE_LIST');
  }

  const summaryText = formatPriceEntriesAsText(params.title, parsedEntries);

  return withTenantTransaction(
    { storeId: params.storeId, role: params.role, userId: params.userId },
    async (tx) => {
      const item = await tx.knowledgeItem.create({
        data: {
          storeId: params.storeId,
          title: params.title,
          type: 'PRICE_LIST',
          scope,
          content: summaryText,
          filePath: storageKey,
          originalFilename: params.file?.originalname ?? null,
          mimeType: params.file?.mimetype ?? null,
          isActive: params.isActive ?? true,
          processingStatus: 'PROCESSING',
          createdBy: params.userId
        }
      });

      await tx.priceListEntry.createMany({
        data: parsedEntries.map((e) => ({
          storeId: params.storeId,
          knowledgeItemId: item.id,
          productName: e.productName,
          sku: e.sku,
          price: e.price,
          currency: e.currency,
          validFrom: e.validFrom,
          validUntil: e.validUntil
        }))
      });

      await insertChunksWithEmbeddings(tx, params.storeId, item.id, params.title, summaryText);

      const completed = await tx.knowledgeItem.update({
        where: { id: item.id },
        data: { processingStatus: 'COMPLETED', processingError: null },
        include: {
          priceListEntries: true,
          _count: { select: { chunks: true, priceListEntries: true } }
        }
      });

      await recordAuditLog(
        {
          storeId: params.storeId,
          userId: params.userId,
          action: 'KNOWLEDGE_PRICE_LIST_CREATED',
          entityType: 'KNOWLEDGE_ITEM',
          entityId: item.id,
          details: { entryCount: parsedEntries.length, scope }
        },
        tx
      );

      return completed;
    }
  );
}

export async function updateKnowledgeItem(params: {
  id: string;
  storeId: string;
  userId: string;
  role: 'HQ_ADMIN' | 'STORE_MANAGER';
  title?: string;
  content?: string;
  isActive?: boolean;
}) {
  const existing = await prisma.knowledgeItem.findUnique({ where: { id: params.id } });
  if (!existing) {
    throw new NotFoundError('Knowledge item not found');
  }
  if (existing.storeId !== params.storeId) {
    throw new ForbiddenError('Cannot modify knowledge item belonging to another store');
  }

  return withTenantTransaction(
    { storeId: params.storeId, role: params.role, userId: params.userId },
    async (tx) => {
      const nextTitle = params.title ?? existing.title;
      const nextContent = params.content ?? existing.content ?? '';
      const contentChanged =
        (params.title !== undefined && params.title !== existing.title) ||
        (params.content !== undefined && params.content !== existing.content);

      if (contentChanged && existing.type !== 'PRICE_LIST' && nextContent) {
        await tx.$executeRaw`
          DELETE FROM knowledge_chunks
          WHERE store_id = ${params.storeId}::uuid
            AND knowledge_item_id = ${existing.id}::uuid
        `;
        await insertChunksWithEmbeddings(tx, params.storeId, existing.id, nextTitle, nextContent);
      }

      const updated = await tx.knowledgeItem.update({
        where: { id: existing.id },
        data: {
          ...(params.title !== undefined ? { title: params.title } : {}),
          ...(params.content !== undefined ? { content: params.content } : {}),
          ...(params.isActive !== undefined ? { isActive: params.isActive } : {}),
          processingStatus: 'COMPLETED',
          processingError: null
        },
        include: { _count: { select: { chunks: true, priceListEntries: true } } }
      });

      await recordAuditLog(
        {
          storeId: params.storeId,
          userId: params.userId,
          action: 'KNOWLEDGE_UPDATED',
          entityType: 'KNOWLEDGE_ITEM',
          entityId: existing.id,
          details: { updatedFields: Object.keys(params) }
        },
        tx
      );

      return updated;
    }
  );
}

export async function deleteKnowledgeItem(params: {
  id: string;
  storeId: string;
  userId: string;
  role: 'HQ_ADMIN' | 'STORE_MANAGER';
}) {
  const existing = await prisma.knowledgeItem.findUnique({ where: { id: params.id } });
  if (!existing) {
    throw new NotFoundError('Knowledge item not found');
  }
  if (existing.storeId !== params.storeId) {
    throw new ForbiddenError('Cannot delete knowledge item belonging to another store');
  }

  await withTenantTransaction(
    { storeId: params.storeId, role: params.role, userId: params.userId },
    async (tx) => {
      await tx.knowledgeItem.delete({
        where: { id: existing.id }
      });

      await recordAuditLog(
        {
          storeId: params.storeId,
          userId: params.userId,
          action: 'KNOWLEDGE_DELETED',
          entityType: 'KNOWLEDGE_ITEM',
          entityId: existing.id,
          details: { title: existing.title, type: existing.type }
        },
        tx
      );
    }
  );

  if (existing.filePath) {
    const storage = getFileStorageProvider();
    await storage.remove(existing.filePath);
  }
}
