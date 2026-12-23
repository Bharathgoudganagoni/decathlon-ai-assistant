import { describe, expect, it } from 'vitest';
import {
  detectLanguage,
  extractOrderNumber,
  isCatalogOverviewQuestion,
  isMedicalOrInjuryQuestion,
  isOrderQuestion,
  isPureGreeting,
  isStoreDetailsQuestion
} from '../../src/modules/chat/orderDetector';
import {
  buildDeterministicTestEmbedding,
  normalizeVector
} from '../../src/modules/embeddings/embeddings.service';
import {
  chunkText,
  extractPdfText,
  parsePriceListBufferOrText
} from '../../src/modules/knowledge/documentParser';
import {
  DEFAULT_WEEKLY_OPENING_HOURS,
  formatWeeklyOpeningHoursSummary,
  getStoreOpenStatus
} from '../../src/modules/store-settings/openingHours';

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

describe('Core domain logic unit tests', () => {
  it('detects English and Hindi customer messages accurately', () => {
    expect(detectLanguage('What is the price of a camping tent?')).toBe('en');
    expect(detectLanguage('क्या आपके स्टोर में साइकिल उपलब्ध है?')).toBe('hi');
    expect(detectLanguage('Kya store aaj khula hai?')).toBe('hi');
  });

  it('detects order questions and extracts order numbers deterministically', () => {
    expect(isOrderQuestion('Where is my order?')).toBe(true);
    expect(isOrderQuestion('What is your return policy?')).toBe(false);
    expect(extractOrderNumber('Where is my order?')).toBeNull();
    expect(extractOrderNumber('My order number is ORD-88421')).toBe('ORD-88421');
    expect(extractOrderNumber('DEC202699')).toBe('DEC202699');
  });

  it('flags medical or injury advice questions', () => {
    expect(isMedicalOrInjuryQuestion('How should I treat my ACL tear and sprain?')).toBe(true);
    expect(isMedicalOrInjuryQuestion('Do you sell knee braces for running?')).toBe(false);
  });

  it('parses CSV price lists and rejects invalid dates or negative prices', () => {
    const csv = [
      'product_name,sku,price,currency,valid_from,valid_until',
      'Quechua NH100 Backpack,Q-101,799,INR,2026-01-01,2027-01-01',
      'Btwin Helmet,B-202,1499.50,INR,,'
    ].join('\n');

    const entries = parsePriceListBufferOrText(csv, 'prices.csv');
    expect(entries).toHaveLength(2);
    expect(entries[0].productName).toBe('Quechua NH100 Backpack');
    expect(entries[0].price).toBe(799);

    expect(() =>
      parsePriceListBufferOrText('product_name,price,currency\nBad Item,-10,INR', 'bad.csv')
    ).toThrow();
  });

  it('chunks long documents cleanly and produces L2-normalized 768-dim vectors', () => {
    const longText = Array.from({ length: 15 }, (_, i) => `Paragraph ${i + 1}: ${'sport '.repeat(35)}`).join('\n\n');
    const chunks = chunkText(longText, 500, 100);
    expect(chunks.length).toBeGreaterThan(2);

    const vec = buildDeterministicTestEmbedding('camping tent waterproof', 768);
    expect(vec).toHaveLength(768);
    const norm = Math.sqrt(normalizeVector(vec).reduce((acc, v) => acc + v * v, 0));
    expect(norm).toBeCloseTo(1, 5);
  });

  it('evaluates store opening hours and holiday exceptions in store timezone', () => {
    // 2026-12-15T06:00:00Z = 11:30 Asia/Kolkata (Tuesday) -> Open (10:00-21:00)
    const openNow = new Date('2026-12-15T06:00:00.000Z');
    const statusOpen = getStoreOpenStatus(
      { timezone: 'Asia/Kolkata', openingHours: DEFAULT_WEEKLY_OPENING_HOURS },
      [],
      openNow
    );
    expect(statusOpen.isOpen).toBe(true);
    expect(statusOpen.currentLocalTime).toBe('11:30');

    // Holiday closure exception on 2026-12-15 -> Closed, next opening Tomorrow at 10:00 AM
    const statusHoliday = getStoreOpenStatus(
      { timezone: 'Asia/Kolkata', openingHours: DEFAULT_WEEKLY_OPENING_HOURS },
      [
        {
          exceptionDate: new Date('2026-12-15T00:00:00.000Z'),
          isClosed: true,
          openingHours: null,
          reason: 'Annual Inventory'
        }
      ],
      openNow
    );
    expect(statusHoliday.isOpen).toBe(false);
    expect(statusHoliday.nextOpeningLabel).toContain('Tomorrow at 10:00 AM');
  });

  it('extracts text from a valid PDF buffer', async () => {
    const pdfBuf = createMinimalValidPdf('Decathlon Cycle Servicing costs INR 499.');
    const extracted = await extractPdfText(pdfBuf);
    expect(extracted).toContain('Decathlon Cycle Servicing costs INR 499.');
  });

  it('detects pure greetings, store details questions, and catalog overview questions accurately', () => {
    expect(isPureGreeting('hi')).toBe(true);
    expect(isPureGreeting('नमस्ते')).toBe(true);
    expect(isPureGreeting('hi what is the price of tent?')).toBe(false);

    expect(isStoreDetailsQuestion('Where is this store located and what are your opening hours?')).toBe(true);
    expect(isStoreDetailsQuestion('स्टोर कहाँ स्थित है और कब खुलता है?')).toBe(true);
    expect(isStoreDetailsQuestion('What is your return policy?')).toBe(false);

    expect(isCatalogOverviewQuestion('What products do you sell and show me the price list')).toBe(true);
    expect(isCatalogOverviewQuestion('What is the price of Expired Promo Bag?')).toBe(false);

    const summary = formatWeeklyOpeningHoursSummary(DEFAULT_WEEKLY_OPENING_HOURS);
    expect(summary).toContain('Monday: 10:00 AM - 9:00 PM');
    expect(summary).toContain('Sunday: 10:00 AM - 9:00 PM');
  });
});
