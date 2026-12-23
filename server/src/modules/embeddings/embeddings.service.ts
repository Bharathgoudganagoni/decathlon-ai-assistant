import { GoogleGenAI } from '@google/genai';
import { env } from '../../config/env';
import { logger } from '../../config/logger';

export type EmbeddingTaskType = 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY';

export interface EmbeddingProvider {
  embed(text: string, taskType?: EmbeddingTaskType): Promise<number[]>;
  embedBatch(texts: string[], taskType?: EmbeddingTaskType): Promise<number[][]>;
}

/**
 * L2-normalizes a vector so cosine similarity works accurately with Matryoshka truncated dimensions.
 */
export function normalizeVector(vec: number[]): number[] {
  let norm = 0;
  for (let i = 0; i < vec.length; i++) {
    norm += vec[i] * vec[i];
  }
  norm = Math.sqrt(norm);
  if (norm === 0) return vec;
  return vec.map((v) => v / norm);
}

/**
 * Converts a numeric vector into a pgvector literal string: "[0.1,0.2,...]".
 */
export function toPgVectorLiteral(vec: number[]): string {
  return `[${vec.map((n) => (Number.isFinite(n) ? n.toFixed(6) : '0')).join(',')}]`;
}

const EMBEDDING_STOP_WORDS = new Set([
  'what',
  'is',
  'the',
  'of',
  'a',
  'an',
  'for',
  'in',
  'at',
  'to',
  'do',
  'you',
  'your',
  'are',
  'can',
  'i',
  'how',
  'much',
  'does',
  'me',
  'and',
  'or'
]);

/**
 * Deterministic lightweight hash-based embedding for offline/test environments when AI_PROVIDER=mock.
 * Uses character n-grams + word tokens (excluding stop-words) so semantically overlapping text yields high cosine similarity.
 */
export function buildDeterministicTestEmbedding(text: string, dims = env.EMBEDDING_DIMENSIONS): number[] {
  const vec = new Array<number>(dims).fill(0);
  const clean = text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').trim();
  if (!clean) {
    vec[0] = 1;
    return vec;
  }

  const allTokens = clean.split(/\s+/).filter(Boolean);
  const meaningfulTokens = allTokens.filter((t) => !EMBEDDING_STOP_WORDS.has(t));
  const tokens = meaningfulTokens.length > 0 ? meaningfulTokens : allTokens;
  for (const token of tokens) {
    let h1 = 2166136261;
    for (let i = 0; i < token.length; i++) {
      h1 ^= token.charCodeAt(i);
      h1 = Math.imul(h1, 16777619);
    }
    const idx = Math.abs(h1) % dims;
    vec[idx] += 2.0;

    // Character trigrams for partial word / multilingual similarity
    for (let i = 0; i <= token.length - 3; i++) {
      const tri = token.slice(i, i + 3);
      let h2 = 2166136261;
      for (let j = 0; j < tri.length; j++) {
        h2 ^= tri.charCodeAt(j);
        h2 = Math.imul(h2, 16777619);
      }
      vec[Math.abs(h2) % dims] += 0.5;
    }
  }

  return normalizeVector(vec);
}

class GeminiEmbeddingProvider implements EmbeddingProvider {
  private client: GoogleGenAI;

  constructor(apiKey: string) {
    this.client = new GoogleGenAI({ apiKey });
  }

  async embed(text: string, taskType: EmbeddingTaskType = 'RETRIEVAL_DOCUMENT'): Promise<number[]> {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await this.client.models.embedContent({
          model: env.EMBEDDING_MODEL,
          contents: text,
          config: {
            taskType,
            outputDimensionality: env.EMBEDDING_DIMENSIONS
          }
        });

        const values = response.embeddings?.[0]?.values;
        if (!values || values.length !== env.EMBEDDING_DIMENSIONS) {
          throw new Error(
            `Embedding dimension mismatch: expected ${env.EMBEDDING_DIMENSIONS}, got ${values?.length ?? 0}`
          );
        }

        return normalizeVector(values);
      } catch (err) {
        lastErr = err;
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 400));
        }
      }
    }
    throw lastErr;
  }

  async embedBatch(
    texts: string[],
    taskType: EmbeddingTaskType = 'RETRIEVAL_DOCUMENT'
  ): Promise<number[][]> {
    if (texts.length === 0) return [];
    const results: number[][] = [];
    // Process in modest batches to respect API rate and payload limits
    const batchSize = 20;
    for (let i = 0; i < texts.length; i += batchSize) {
      const slice = texts.slice(i, i + batchSize);
      const response = await this.client.models.embedContent({
        model: env.EMBEDDING_MODEL,
        contents: slice,
        config: {
          taskType,
          outputDimensionality: env.EMBEDDING_DIMENSIONS
        }
      });

      const embeddings = response.embeddings ?? [];
      if (embeddings.length !== slice.length) {
        throw new Error(
          `Batch embedding count mismatch: expected ${slice.length}, got ${embeddings.length}`
        );
      }
      for (const item of embeddings) {
        if (!item.values || item.values.length !== env.EMBEDDING_DIMENSIONS) {
          throw new Error(
            `Embedding dimension mismatch: expected ${env.EMBEDDING_DIMENSIONS}, got ${item.values?.length ?? 0}`
          );
        }
        results.push(normalizeVector(item.values));
      }
    }
    return results;
  }
}

class MockEmbeddingProvider implements EmbeddingProvider {
  async embed(text: string): Promise<number[]> {
    return buildDeterministicTestEmbedding(text, env.EMBEDDING_DIMENSIONS);
  }

  async embedBatch(texts: string[]): Promise<number[][]> {
    return texts.map((t) => buildDeterministicTestEmbedding(t, env.EMBEDDING_DIMENSIONS));
  }
}

let customProviderOverride: EmbeddingProvider | null = null;

export function setEmbeddingProviderForTesting(provider: EmbeddingProvider | null): void {
  customProviderOverride = provider;
}

export function getEmbeddingProvider(): EmbeddingProvider {
  if (customProviderOverride) {
    return customProviderOverride;
  }
  if (env.AI_PROVIDER === 'mock' || !env.GEMINI_API_KEY) {
    if (env.AI_PROVIDER === 'gemini' && !env.GEMINI_API_KEY && env.NODE_ENV !== 'test') {
      logger.warn('GEMINI_API_KEY is not set; using deterministic local fallback embeddings');
    }
    return new MockEmbeddingProvider();
  }
  return new GeminiEmbeddingProvider(env.GEMINI_API_KEY);
}
