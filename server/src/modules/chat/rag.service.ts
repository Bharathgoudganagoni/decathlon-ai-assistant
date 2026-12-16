import { env } from '../../config/env';
import { prisma } from '../../db/prisma';
import { getEmbeddingProvider, toPgVectorLiteral } from '../embeddings/embeddings.service';

export interface RetrievedLesson {
  id: string;
  question: string;
  correctedAnswer: string;
  similarity: number;
  source: 'STORE_LESSON';
}

export interface RetrievedChunk {
  id: string;
  knowledgeItemId: string;
  title: string;
  type: string;
  scope: 'STORE' | 'GLOBAL';
  chunkText: string;
  similarity: number;
}

export interface RetrievedPriceEntry {
  id: string;
  knowledgeItemId: string;
  scope: 'STORE' | 'GLOBAL';
  productName: string;
  sku: string | null;
  price: string;
  currency: string;
  validFrom: Date | null;
  validUntil: Date | null;
}

export interface RetrievalBundle {
  lessons: RetrievedLesson[];
  storeChunks: RetrievedChunk[];
  globalChunks: RetrievedChunk[];
  storePrices: RetrievedPriceEntry[];
  globalPrices: RetrievedPriceEntry[];
  hasSufficientEvidence: boolean;
}

function extractSearchTerms(query: string): string[] {
  const stopWords = new Set([
    'what',
    'is',
    'the',
    'price',
    'of',
    'a',
    'an',
    'for',
    'in',
    'at',
    'to',
    'do',
    'you',
    'have',
    'are',
    'store',
    'can',
    'i',
    'how',
    'much',
    'does',
    'cost',
    'tell',
    'me',
    'about',
    'and',
    'or',
    'when',
    'where'
  ]);

  return query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !stopWords.has(w))
    .slice(0, 6);
}

/**
 * Pure retrieval service (separate from LLM response generation).
 * Retrieval order:
 * 1. Active lessons belonging ONLY to the current store.
 * 2. Active knowledge & non-expired prices belonging to the current store.
 * 3. Active GLOBAL knowledge & non-expired prices belonging to Head Office.
 * Store-specific knowledge always takes precedence over global knowledge.
 */
export async function retrieveStoreSupportContext(params: {
  storeId: string;
  query: string;
}): Promise<RetrievalBundle> {
  const embedder = getEmbeddingProvider();
  const queryVector = await embedder.embed(params.query, 'RETRIEVAL_QUERY');
  const vecLiteral = toPgVectorLiteral(queryVector);

  // 1. Active store-specific lessons ONLY (never cross-store)
  const rawLessons = await prisma.$queryRaw<
    Array<{
      id: string;
      question: string;
      corrected_answer: string;
      similarity: number;
    }>
  >`
    SELECT
      id,
      question,
      corrected_answer,
      CASE
        WHEN embedding IS NOT NULL THEN 1 - (embedding <=> ${vecLiteral}::vector)
        ELSE 0
      END AS similarity
    FROM lessons
    WHERE store_id = ${params.storeId}::uuid
      AND is_active = TRUE
    ORDER BY
      CASE WHEN embedding IS NOT NULL THEN embedding <=> ${vecLiteral}::vector ELSE 999 END ASC,
      created_at DESC
    LIMIT 5
  `;

  const lessons: RetrievedLesson[] = rawLessons
    .filter((l) => Number(l.similarity) >= env.RAG_LESSON_SIMILARITY_THRESHOLD)
    .map((l) => ({
      id: l.id,
      question: l.question,
      correctedAnswer: l.corrected_answer,
      similarity: Number(l.similarity),
      source: 'STORE_LESSON' as const
    }));

  // 2. Active store-specific knowledge chunks
  const rawStoreChunks = await prisma.$queryRaw<
    Array<{
      id: string;
      knowledge_item_id: string;
      title: string;
      type: string;
      scope: string;
      chunk_text: string;
      similarity: number;
    }>
  >`
    SELECT
      kc.id,
      kc.knowledge_item_id,
      ki.title,
      ki.type,
      ki.scope,
      kc.chunk_text,
      1 - (kc.embedding <=> ${vecLiteral}::vector) AS similarity
    FROM knowledge_chunks kc
    INNER JOIN knowledge_items ki ON ki.id = kc.knowledge_item_id AND ki.store_id = kc.store_id
    WHERE kc.store_id = ${params.storeId}::uuid
      AND ki.scope = 'STORE'
      AND ki.type <> 'PRICE_LIST'
      AND ki.is_active = TRUE
      AND ki.processing_status = 'COMPLETED'
    ORDER BY kc.embedding <=> ${vecLiteral}::vector ASC
    LIMIT 6
  `;

  const storeChunks: RetrievedChunk[] = rawStoreChunks
    .filter((c) => Number(c.similarity) >= env.RAG_SIMILARITY_THRESHOLD)
    .map((c) => ({
      id: c.id,
      knowledgeItemId: c.knowledge_item_id,
      title: c.title,
      type: c.type,
      scope: 'STORE' as const,
      chunkText: c.chunk_text,
      similarity: Number(c.similarity)
    }));

  // 3. Active GLOBAL knowledge chunks belonging to Head Office
  const rawGlobalChunks = await prisma.$queryRaw<
    Array<{
      id: string;
      knowledge_item_id: string;
      title: string;
      type: string;
      scope: string;
      chunk_text: string;
      similarity: number;
    }>
  >`
    SELECT
      kc.id,
      kc.knowledge_item_id,
      ki.title,
      ki.type,
      ki.scope,
      kc.chunk_text,
      1 - (kc.embedding <=> ${vecLiteral}::vector) AS similarity
    FROM knowledge_chunks kc
    INNER JOIN knowledge_items ki ON ki.id = kc.knowledge_item_id AND ki.store_id = kc.store_id
    INNER JOIN stores s ON s.id = ki.store_id
    WHERE s.is_system_record = TRUE
      AND ki.scope = 'GLOBAL'
      AND ki.type <> 'PRICE_LIST'
      AND ki.is_active = TRUE
      AND ki.processing_status = 'COMPLETED'
    ORDER BY kc.embedding <=> ${vecLiteral}::vector ASC
    LIMIT 6
  `;

  const globalChunks: RetrievedChunk[] = rawGlobalChunks
    .filter((c) => Number(c.similarity) >= env.RAG_SIMILARITY_THRESHOLD)
    .map((c) => ({
      id: c.id,
      knowledgeItemId: c.knowledge_item_id,
      title: c.title,
      type: c.type,
      scope: 'GLOBAL' as const,
      chunkText: c.chunk_text,
      similarity: Number(c.similarity)
    }));

  // 4. Structured non-expired price list matching (store first, then global)
  const terms = extractSearchTerms(params.query);
  let storePrices: RetrievedPriceEntry[] = [];
  let globalPrices: RetrievedPriceEntry[] = [];

  if (terms.length > 0) {
    const now = new Date();
    const orFilters = terms.flatMap((t) => [
      { productName: { contains: t, mode: 'insensitive' as const } },
      { sku: { contains: t, mode: 'insensitive' as const } }
    ]);

    const rawStorePrices = await prisma.priceListEntry.findMany({
      where: {
        storeId: params.storeId,
        knowledgeItem: { isActive: true, scope: 'STORE', processingStatus: 'COMPLETED' },
        AND: [
          { OR: orFilters },
          { OR: [{ validUntil: null }, { validUntil: { gte: now } }] },
          { OR: [{ validFrom: null }, { validFrom: { lte: now } }] }
        ]
      },
      take: 8
    });

    storePrices = rawStorePrices.map((p) => ({
      id: p.id,
      knowledgeItemId: p.knowledgeItemId,
      scope: 'STORE',
      productName: p.productName,
      sku: p.sku,
      price: p.price.toString(),
      currency: p.currency,
      validFrom: p.validFrom,
      validUntil: p.validUntil
    }));

    const rawGlobalPrices = await prisma.priceListEntry.findMany({
      where: {
        knowledgeItem: {
          isActive: true,
          scope: 'GLOBAL',
          processingStatus: 'COMPLETED',
          store: { isSystemRecord: true }
        },
        AND: [
          { OR: orFilters },
          { OR: [{ validUntil: null }, { validUntil: { gte: now } }] },
          { OR: [{ validFrom: null }, { validFrom: { lte: now } }] }
        ]
      },
      take: 8
    });

    globalPrices = rawGlobalPrices.map((p) => ({
      id: p.id,
      knowledgeItemId: p.knowledgeItemId,
      scope: 'GLOBAL',
      productName: p.productName,
      sku: p.sku,
      price: p.price.toString(),
      currency: p.currency,
      validFrom: p.validFrom,
      validUntil: p.validUntil
    }));
  }

  const hasSufficientEvidence =
    lessons.length > 0 ||
    storeChunks.length > 0 ||
    globalChunks.length > 0 ||
    storePrices.length > 0 ||
    globalPrices.length > 0;

  return {
    lessons,
    storeChunks,
    globalChunks,
    storePrices,
    globalPrices,
    hasSufficientEvidence
  };
}
