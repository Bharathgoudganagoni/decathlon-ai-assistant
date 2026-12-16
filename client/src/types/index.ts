export type UserRole = 'HQ_ADMIN' | 'STORE_MANAGER';

export interface AuthUser {
  id: string;
  storeId: string;
  name: string;
  email: string;
  role: UserRole;
  store: {
    id: string;
    name: string;
    slug: string;
    isSystemRecord: boolean;
    timezone: string;
  };
}

export interface StoreOpenStatus {
  isOpen: boolean;
  timezone: string;
  currentLocalDate: string;
  currentLocalTime: string;
  reason?: string | null;
  nextOpeningAt: string | null;
  nextOpeningLabel: string | null;
}

export interface OpeningPeriod {
  open: string;
  close: string;
}

export interface DayOpeningHours {
  isClosed: boolean;
  periods: OpeningPeriod[];
}

export type WeekdayKey =
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday'
  | 'saturday'
  | 'sunday';

export type WeeklyOpeningHours = Record<WeekdayKey, DayOpeningHours>;

export interface StoreDto {
  id: string;
  name: string;
  slug: string;
  address: string | null;
  city: string | null;
  timezone: string;
  openingHours: WeeklyOpeningHours;
  isSystemRecord: boolean;
  isActive: boolean;
  chatUrl: string | null;
  chatPath: string | null;
  createdAt: string;
  updatedAt: string;
  openStatus?: StoreOpenStatus;
  counts?: {
    users?: number;
    conversations?: number;
    pendingQuestions?: number;
    knowledgeItems?: number;
  };
}

export interface KnowledgeItemDto {
  id: string;
  storeId: string;
  title: string;
  type: 'TEXT' | 'PDF' | 'PRICE_LIST';
  scope: 'STORE' | 'GLOBAL';
  content: string | null;
  filePath: string | null;
  originalFilename: string | null;
  mimeType: string | null;
  isActive: boolean;
  processingStatus: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  processingError: string | null;
  createdAt: string;
  updatedAt: string;
  creator?: { id: string; name: string; email: string } | null;
  _count?: { chunks: number; priceListEntries: number };
  priceListEntries?: Array<{
    id: string;
    productName: string;
    sku: string | null;
    price: string;
    currency: string;
    validFrom: string | null;
    validUntil: string | null;
  }>;
  chunks?: Array<{
    id: string;
    chunkIndex: number;
    chunkText: string;
  }>;
}
