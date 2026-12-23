import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { env } from '../src/config/env';
import { disconnectDb, prisma } from '../src/db/prisma';
import { withTenantTransaction } from '../src/db/tenantContext';
import { getEmbeddingProvider, toPgVectorLiteral } from '../src/modules/embeddings/embeddings.service';
import {
  chunkText,
  formatPriceEntriesAsText,
  ParsedPriceListEntry
} from '../src/modules/knowledge/documentParser';
import {
  DEFAULT_WEEKLY_OPENING_HOURS,
  formatWeeklyOpeningHoursSummary,
  normalizeWeeklyOpeningHours
} from '../src/modules/store-settings/openingHours';

const CITY_ADDRESS_DEFAULTS: Record<string, { city: string; address: string }> = {
  hyderabad: {
    city: 'Hyderabad',
    address: 'Plot 12, Madhapur Main Road, HITEC City, Hyderabad, Telangana 500081'
  },
  bengaluru: {
    city: 'Bengaluru',
    address: 'Survey No. 42, Sarjapur Outer Ring Road, Bengaluru, Karnataka 560103'
  },
  bangalore: {
    city: 'Bengaluru',
    address: 'Survey No. 42, Sarjapur Outer Ring Road, Bengaluru, Karnataka 560103'
  },
  pune: {
    city: 'Pune',
    address: 'Amanora Park Town, Hadapsar, Pune, Maharashtra 411028'
  },
  mumbai: {
    city: 'Mumbai',
    address: 'R City Mall, LBS Marg, Ghatkopar West, Mumbai, Maharashtra 400086'
  },
  chennai: {
    city: 'Chennai',
    address: 'OMR Road, Padur, Kazhipattur, Chennai, Tamil Nadu 603103'
  },
  delhi: {
    city: 'New Delhi',
    address: 'DLF Avenue Sports Zone, Saket, New Delhi 110017'
  }
};

function toTitleCase(input: string): string {
  return input
    .trim()
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

function resolveRealisticStoreLocation(store: {
  name: string;
  city: string | null;
  address: string | null;
  isSystemRecord: boolean;
}): { city: string; address: string } {
  const rawCity = (store.city || '').trim();
  const cityKey = rawCity.toLowerCase();
  const cityTemplate = CITY_ADDRESS_DEFAULTS[cityKey];

  if (store.isSystemRecord) {
    return {
      city: cityTemplate?.city ?? (rawCity ? toTitleCase(rawCity) : 'Bengaluru'),
      address:
        store.address?.trim() ||
        'Unit 1, Whitefield Sports Retail Corporate Park, Bengaluru, Karnataka 560066'
    };
  }

  const normalizedCity = cityTemplate?.city ?? (rawCity ? toTitleCase(rawCity) : 'Hyderabad');
  const resolvedAddress =
    store.address?.trim() ||
    cityTemplate?.address ||
    `Main Sports Complex, ${normalizedCity} Retail Hub`;

  return { city: normalizedCity, address: resolvedAddress };
}

function buildStandardPriceEntries(validFrom: Date, validUntil: Date): ParsedPriceListEntry[] {
  return [
    {
      productName: 'Quechua MH100 2-Person Camping Tent',
      sku: 'Q-MH100-2P',
      price: 4999,
      currency: 'INR',
      validFrom,
      validUntil
    },
    {
      productName: 'Quechua NH100 20L Hiking Backpack',
      sku: 'Q-NH100-20L',
      price: 799,
      currency: 'INR',
      validFrom,
      validUntil
    },
    {
      productName: 'Btwin Rockrider ST30 Mountain Bike',
      sku: 'BT-ST30',
      price: 11999,
      currency: 'INR',
      validFrom,
      validUntil
    },
    {
      productName: 'Btwin 500 Cycling Helmet',
      sku: 'BT-HLM500',
      price: 1499,
      currency: 'INR',
      validFrom,
      validUntil
    },
    {
      productName: 'Kalenji Run Active Running Shoes',
      sku: 'KL-RUNACT',
      price: 2499,
      currency: 'INR',
      validFrom,
      validUntil
    },
    {
      productName: 'Perfly BR 190 Badminton Racket',
      sku: 'PF-BR190',
      price: 999,
      currency: 'INR',
      validFrom,
      validUntil
    },
    {
      productName: 'Perfly Nylon Shuttlecock Pack (6 pcs)',
      sku: 'PF-SH6',
      price: 499,
      currency: 'INR',
      validFrom,
      validUntil
    },
    {
      productName: 'Kipsta F500 Size 5 Football',
      sku: 'KP-F500',
      price: 999,
      currency: 'INR',
      validFrom,
      validUntil
    },
    {
      productName: 'Domyos 8mm Comfort Yoga & Fitness Mat',
      sku: 'DM-YOGA8',
      price: 1299,
      currency: 'INR',
      validFrom,
      validUntil
    },
    {
      productName: 'Domyos 5kg Hex Dumbbell (Single)',
      sku: 'DM-DB5',
      price: 1399,
      currency: 'INR',
      validFrom,
      validUntil
    },
    {
      productName: 'Nabaiji Xbase Anti-Fog Swimming Goggles',
      sku: 'NB-XBASE',
      price: 599,
      currency: 'INR',
      validFrom,
      validUntil
    },
    {
      productName: 'FLX Cricket Tennis Ball Bat',
      sku: 'FLX-BAT1',
      price: 1699,
      currency: 'INR',
      validFrom,
      validUntil
    }
  ];
}

async function createCompletedKnowledgeItemWithEmbeddings(params: {
  storeId: string;
  userId: string | null;
  role: 'HQ_ADMIN' | 'STORE_MANAGER';
  scope: 'GLOBAL' | 'STORE';
  title: string;
  type: 'TEXT' | 'PRICE_LIST';
  content: string;
  priceEntries?: ParsedPriceListEntry[];
}): Promise<'CREATED' | 'SKIPPED'> {
  const existing = await prisma.knowledgeItem.findFirst({
    where: {
      storeId: params.storeId,
      scope: params.scope,
      title: params.title,
      processingStatus: 'COMPLETED'
    },
    select: { id: true }
  });

  if (existing) {
    return 'SKIPPED';
  }

  // Generate embeddings BEFORE opening DB transaction so WAN latency never times out transactions
  const chunks = chunkText(`${params.title}\n\n${params.content}`);
  const embedder = getEmbeddingProvider();
  const vectors =
    chunks.length > 0 ? await embedder.embedBatch(chunks, 'RETRIEVAL_DOCUMENT') : [];

  await withTenantTransaction(
    { storeId: params.storeId, role: params.role, userId: params.userId },
    async (tx) => {
      const item = await tx.knowledgeItem.create({
        data: {
          storeId: params.storeId,
          title: params.title,
          type: params.type,
          scope: params.scope,
          content: params.content,
          isActive: true,
          processingStatus: 'COMPLETED',
          processingError: null,
          createdBy: params.userId
        }
      });

      if (params.priceEntries && params.priceEntries.length > 0) {
        await tx.priceListEntry.createMany({
          data: params.priceEntries.map((e) => ({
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
      }

      for (let i = 0; i < chunks.length; i++) {
        const chunkId = crypto.randomUUID();
        const vecLiteral = toPgVectorLiteral(vectors[i]);
        await tx.$executeRaw`
          INSERT INTO knowledge_chunks (id, store_id, knowledge_item_id, chunk_text, embedding, chunk_index)
          VALUES (${chunkId}::uuid, ${params.storeId}::uuid, ${item.id}::uuid, ${chunks[i]}, ${vecLiteral}::vector, ${i})
        `;
      }

      await tx.auditLog.create({
        data: {
          storeId: params.storeId,
          userId: params.userId,
          action:
            params.type === 'PRICE_LIST'
              ? 'KNOWLEDGE_PRICE_LIST_CREATED'
              : 'KNOWLEDGE_CREATED',
          entityType: 'KNOWLEDGE_ITEM',
          entityId: item.id,
          details: {
            source: 'populate-knowledge',
            scope: params.scope,
            type: params.type,
            title: params.title,
            chunkCount: chunks.length
          }
        }
      });
    },
    { maxWait: 10000, timeout: 30000 }
  );

  return 'CREATED';
}

async function main() {
  const dbHost = (() => {
    try {
      return new URL(env.DATABASE_URL).hostname;
    } catch {
      return 'unknown-host';
    }
  })();

  console.log('--- SportAssist AI Store Knowledge & Profile Populator ---');
  console.log(`Target database host: ${dbHost}`);
  console.log(
    `Embedding configuration: provider=${env.AI_PROVIDER}, hasGeminiKey=${Boolean(env.GEMINI_API_KEY)}, model=${env.EMBEDDING_MODEL}, dims=${env.EMBEDDING_DIMENSIONS}`
  );

  const validFrom = new Date('2026-01-01T00:00:00.000Z');
  const validUntil = new Date('2028-12-31T23:59:59.000Z');
  const basePriceEntries = buildStandardPriceEntries(validFrom, validUntil);

  const stores = await prisma.store.findMany({
    orderBy: [{ isSystemRecord: 'desc' }, { createdAt: 'asc' }],
    include: {
      users: {
        where: { isActive: true },
        orderBy: { createdAt: 'asc' },
        select: { id: true, role: true, name: true }
      }
    }
  });

  for (const store of stores) {
    // 1. Complete missing real store details (address, clean city, full 7-day opening hours)
    const loc = resolveRealisticStoreLocation(store);
    const rawHours =
      store.openingHours && typeof store.openingHours === 'object'
        ? (store.openingHours as Record<string, unknown>)
        : {};
    const hasAllWeekdays = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].every(
      (d) => d in rawHours
    );
    const normalizedHours = hasAllWeekdays
      ? normalizeWeeklyOpeningHours(store.openingHours)
      : normalizeWeeklyOpeningHours({ ...DEFAULT_WEEKLY_OPENING_HOURS, ...rawHours });

    const needsProfileUpdate =
      !store.address?.trim() ||
      (store.city || '').trim() !== loc.city ||
      !hasAllWeekdays;

    if (needsProfileUpdate) {
      await prisma.store.update({
        where: { id: store.id },
        data: {
          city: loc.city,
          address: loc.address,
          openingHours: normalizedHours as unknown as Prisma.InputJsonValue
        }
      });
      console.log(`Updated store profile details for "${store.name}" (${store.slug}) -> ${loc.address}`);
    }

    const weeklyHoursText = formatWeeklyOpeningHoursSummary(normalizedHours);

    if (store.isSystemRecord) {
      // 2A. Global Head Office Knowledge Base
      const hqCreator = store.users.find((u) => u.role === 'HQ_ADMIN') ?? null;
      const globalItems: Array<{
        title: string;
        type: 'TEXT' | 'PRICE_LIST';
        content: string;
        priceEntries?: ParsedPriceListEntry[];
      }> = [
        {
          title: 'Global Return, Exchange & Refund Policy',
          type: 'TEXT',
          content:
            'Decathlon SportAssist stores offer a 30-day return policy with original purchase invoice or digital receipt for unused products with tags intact. Decathlon registered loyalty members enjoy a 90-day exchange window on eligible unused sporting goods. For hygiene and safety reasons, opened swimwear, innerwear, nutrition consumables, and customized items cannot be returned unless defective. Approved refunds are processed within 5 to 7 business days to the original payment method or instantly as store exchange credit.'
        },
        {
          title: 'Global Product Warranty & Quality Guarantee',
          type: 'TEXT',
          content:
            'All Decathlon in-house sports brands (Quechua, Btwin, Rockrider, Kalenji, Kiprun, Perfly, Kipsta, Domyos, Nabaiji, Artengo, and FLX) carry a minimum 2-year manufacturing defect warranty from the date of purchase. Eligible Btwin and Rockrider aluminum bicycle frames include extended frame warranty coverage under normal riding conditions. Warranty claims do not cover normal wear and tear or accidental damage. Customers can bring the item and purchase invoice or registered phone/email to any retail store service counter for inspection.'
        },
        {
          title: 'Global Click & Collect, Delivery & Payment Guide',
          type: 'TEXT',
          content:
            'Customers can place Click & Collect orders online and pick them up at the chosen retail store pickup counter after receiving the ready-for-pickup confirmation, by presenting their order ID and a valid photo ID. All stores accept UPI (Google Pay, PhonePe, Paytm), Visa/Mastercard/RuPay debit and credit cards, NetBanking, Decathlon Gift Cards, and Cash. Note: Real-time live shelf stock quantities and live parcel tracking cannot be confirmed automatically without checking your order number with the store team.'
        },
        {
          title: 'Global Decathlon Standard Sports Catalog Price List',
          type: 'PRICE_LIST',
          content: formatPriceEntriesAsText(
            'Global Decathlon Standard Sports Catalog Price List',
            basePriceEntries
          ),
          priceEntries: basePriceEntries
        }
      ];

      for (const item of globalItems) {
        const res = await createCompletedKnowledgeItemWithEmbeddings({
          storeId: store.id,
          userId: hqCreator?.id ?? null,
          role: 'HQ_ADMIN',
          scope: 'GLOBAL',
          title: item.title,
          type: item.type,
          content: item.content,
          priceEntries: item.priceEntries
        });
        console.log(`  [GLOBAL] ${store.slug} -> "${item.title}": ${res}`);
      }
      continue;
    }

    // 2B. Store-Specific Knowledge Base for every retail store
    const managerCreator = store.users.find((u) => u.role === 'STORE_MANAGER') ?? null;
    const storePriceEntries: ParsedPriceListEntry[] = [
      ...basePriceEntries,
      {
        productName: `${store.name} Complete Bicycle Tune-Up Service`,
        sku: 'WS-BIKE-TUNE',
        price: 499,
        currency: 'INR',
        validFrom,
        validUntil
      },
      {
        productName: 'Badminton Racket Restringing Labor Service',
        sku: 'WS-STR-LABOR',
        price: 199,
        currency: 'INR',
        validFrom,
        validUntil
      }
    ];

    const storeItems: Array<{
      title: string;
      type: 'TEXT' | 'PRICE_LIST';
      content: string;
      priceEntries?: ParsedPriceListEntry[];
    }> = [
      {
        title: `${store.name} Store Guide, Location & Facilities`,
        type: 'TEXT',
        content: `${store.name} (${store.slug}) is located at ${loc.address} in ${loc.city}. Store Timezone: ${store.timezone}. Weekly Opening Hours: ${weeklyHoursText}. Customer facilities at ${store.name} include complimentary car and two-wheeler parking, dedicated cycling and scooter trial track, indoor badminton and basketball testing zone, running shoe gait and fitting area, wheelchair-accessible aisles, fitting rooms, Click & Collect pickup desk, and express self-checkout billing counters.`
      },
      {
        title: `${store.name} Workshop, Cycle Servicing & Racket Stringing`,
        type: 'TEXT',
        content: `${store.name} features an in-house sports workshop in ${loc.city}. Services include bicycle safety checks, brake and gear tuning (INR 499 complete tune-up), inner tube and puncture repair, accessory installation (mudguards, stands, baskets), badminton and tennis racket restringing (INR 199 labor charge, or complimentary labor when purchasing eligible Decathlon racket strings in store), and badminton grip replacement. Basic tire inflation and quick safety checks are available same day; full cycle servicing and custom racket stringing typically take 24 to 48 hours depending on workshop queue.`
      },
      {
        title: `${store.name} Store Policies, Loyalty & Customer Care`,
        type: 'TEXT',
        content: `At ${store.name}, customers enjoy hassle-free in-store returns within 30 days with original invoice and tags, plus 90-day exchanges for registered Decathlon loyalty members at the Welcome & Returns desk. We accept UPI, debit/credit cards, cash, and Decathlon Gift Cards. We also assist schools, academies, and corporate teams in ${loc.city} with bulk sports kit inquiries—share your requirements and contact email in chat if you need a custom store follow-up. Note: Exact live rack stock counts cannot be confirmed automatically; the store manager team replies by email when specialized stock checks are requested.`
      },
      {
        title: `${store.name} Sports Gear & Workshop Price List`,
        type: 'PRICE_LIST',
        content: formatPriceEntriesAsText(
          `${store.name} Sports Gear & Workshop Price List`,
          storePriceEntries
        ),
        priceEntries: storePriceEntries
      }
    ];

    for (const item of storeItems) {
      const res = await createCompletedKnowledgeItemWithEmbeddings({
        storeId: store.id,
        userId: managerCreator?.id ?? null,
        role: managerCreator ? 'STORE_MANAGER' : 'HQ_ADMIN',
        scope: 'STORE',
        title: item.title,
        type: item.type,
        content: item.content,
        priceEntries: item.priceEntries
      });
      console.log(`  [STORE] ${store.slug} -> "${item.title}": ${res}`);
    }
  }

  console.log('Store details & knowledge population completed successfully.');
}

main()
  .catch((err) => {
    console.error('Populate knowledge failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectDb();
  });
