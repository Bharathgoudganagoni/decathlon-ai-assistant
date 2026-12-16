import { parse as parseCsv } from 'csv-parse/sync';
import pdfParse from 'pdf-parse';
import { AppError } from '../../utils/errors';

export interface ParsedPriceListEntry {
  productName: string;
  sku: string | null;
  price: number;
  currency: string;
  validFrom: Date | null;
  validUntil: Date | null;
}

export async function extractPdfText(buffer: Buffer): Promise<string> {
  try {
    // Pass a plain Uint8Array copy because pdf-parse's bundled pdf.js v1.10 misreads
    // Node Buffer instances on modern Node runtimes.
    const data = new Uint8Array(buffer);
    const result = await pdfParse(data as unknown as Buffer);
    const cleaned = (result.text || '')
      .replace(/\r\n/g, '\n')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    if (!cleaned) {
      throw new AppError(
        'No extractable text found in PDF (scanned image-only PDFs are not supported without OCR)',
        400,
        'EMPTY_PDF_TEXT'
      );
    }
    return cleaned;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(
      `Failed to parse PDF document: ${err instanceof Error ? err.message : 'Unknown error'}`,
      400,
      'PDF_PARSE_ERROR'
    );
  }
}

/**
 * Splits long text into overlapping chunks suitable for semantic embeddings (~800 chars per chunk).
 */
export function chunkText(text: string, maxChars = 850, overlapChars = 150): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  if (normalized.length <= maxChars) return [normalized];

  const paragraphs = normalized.split(/\n\n+/).map((p) => p.trim()).filter(Boolean);
  const chunks: string[] = [];
  let current = '';

  for (const para of paragraphs) {
    if (para.length > maxChars) {
      if (current) {
        chunks.push(current.trim());
        current = '';
      }
      // Split oversized paragraph by sentences or fixed slices
      let start = 0;
      while (start < para.length) {
        let end = Math.min(start + maxChars, para.length);
        if (end < para.length) {
          const lastBreak = Math.max(para.lastIndexOf('. ', end), para.lastIndexOf(' ', end));
          if (lastBreak > start + Math.floor(maxChars * 0.5)) {
            end = lastBreak + 1;
          }
        }
        chunks.push(para.slice(start, end).trim());
        if (end >= para.length) break;
        start = Math.max(0, end - overlapChars);
      }
      continue;
    }

    if ((current + '\n\n' + para).trim().length <= maxChars) {
      current = current ? `${current}\n\n${para}` : para;
    } else {
      if (current) {
        chunks.push(current.trim());
      }
      const tail = current.slice(-overlapChars).trim();
      current = tail && tail.length + para.length + 2 <= maxChars ? `${tail}\n\n${para}` : para;
    }
  }

  if (current.trim()) {
    chunks.push(current.trim());
  }

  return chunks;
}

function parseOptionalDate(val: unknown, fieldName: string): Date | null {
  if (val === undefined || val === null || String(val).trim() === '') return null;
  const d = new Date(String(val).trim());
  if (Number.isNaN(d.getTime())) {
    throw new AppError(`Invalid date in "${fieldName}": ${String(val)}`, 400, 'INVALID_PRICE_LIST');
  }
  return d;
}

function normalizePriceRow(raw: Record<string, unknown>, rowIndex: number): ParsedPriceListEntry {
  const productName = String(
    raw.product_name ?? raw.productName ?? raw.product ?? raw.name ?? ''
  ).trim();
  if (!productName) {
    throw new AppError(
      `Price list row ${rowIndex + 1} is missing product_name`,
      400,
      'INVALID_PRICE_LIST'
    );
  }

  const rawPrice = raw.price ?? raw.amount ?? raw.unit_price;
  const priceNum = Number(String(rawPrice ?? '').replace(/,/g, '').trim());
  if (!Number.isFinite(priceNum) || priceNum < 0) {
    throw new AppError(
      `Price list row ${rowIndex + 1} ("${productName}") has invalid non-negative price`,
      400,
      'INVALID_PRICE_LIST'
    );
  }

  const currency = String(raw.currency ?? 'INR').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new AppError(
      `Price list row ${rowIndex + 1} ("${productName}") currency must be a 3-letter ISO code`,
      400,
      'INVALID_PRICE_LIST'
    );
  }

  const skuRaw = raw.sku ?? raw.SKU ?? raw.code ?? null;
  const sku = skuRaw !== null && String(skuRaw).trim() !== '' ? String(skuRaw).trim() : null;

  const validFrom = parseOptionalDate(raw.valid_from ?? raw.validFrom, 'valid_from');
  const validUntil = parseOptionalDate(raw.valid_until ?? raw.validUntil, 'valid_until');

  if (validFrom && validUntil && validUntil <= validFrom) {
    throw new AppError(
      `Price list row ${rowIndex + 1} ("${productName}") valid_until must be later than valid_from`,
      400,
      'INVALID_PRICE_LIST'
    );
  }

  return {
    productName,
    sku,
    price: Number(priceNum.toFixed(2)),
    currency,
    validFrom,
    validUntil
  };
}

export function parsePriceListBufferOrText(
  content: string,
  filename?: string
): ParsedPriceListEntry[] {
  const trimmed = content.trim();
  if (!trimmed) {
    throw new AppError('Price list file or content is empty', 400, 'EMPTY_PRICE_LIST');
  }

  const isJson = filename?.toLowerCase().endsWith('.json') || trimmed.startsWith('[');
  let rows: Record<string, unknown>[];

  if (isJson) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new AppError('Invalid JSON price list format', 400, 'INVALID_PRICE_LIST');
    }
    if (!Array.isArray(parsed)) {
      throw new AppError('JSON price list must be an array of entries', 400, 'INVALID_PRICE_LIST');
    }
    rows = parsed as Record<string, unknown>[];
  } else {
    try {
      rows = parseCsv(trimmed, {
        columns: true,
        skip_empty_lines: true,
        trim: true
      }) as Record<string, unknown>[];
    } catch (err) {
      throw new AppError(
        `Failed to parse CSV price list: ${err instanceof Error ? err.message : 'Invalid CSV'}`,
        400,
        'INVALID_PRICE_LIST'
      );
    }
  }

  if (rows.length === 0) {
    throw new AppError('Price list contains zero product rows', 400, 'EMPTY_PRICE_LIST');
  }

  return rows.map((row, idx) => normalizePriceRow(row, idx));
}

export function formatPriceEntriesAsText(title: string, entries: ParsedPriceListEntry[]): string {
  const lines = entries.map((e) => {
    const skuPart = e.sku ? ` (SKU: ${e.sku})` : '';
    const validityPart =
      e.validFrom || e.validUntil
        ? ` [Valid: ${e.validFrom ? e.validFrom.toISOString().slice(0, 10) : 'any'} to ${e.validUntil ? e.validUntil.toISOString().slice(0, 10) : 'open'}]`
        : '';
    return `- ${e.productName}${skuPart}: ${e.currency} ${e.price.toFixed(2)}${validityPart}`;
  });
  return `Price List: ${title}\n${lines.join('\n')}`;
}
