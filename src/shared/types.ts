export type LanguageSetting = 'auto' | 'en' | 'fr';
export type ResolvedLanguage = 'en' | 'fr';

export type CurrencyCode =
  | 'AUTO'
  | 'EUR'
  | 'USD'
  | 'GBP'
  | 'CHF'
  | 'CAD'
  | 'AUD'
  | 'PLN'
  | 'BRL'
  | 'RUB'
  | 'TRY'
  | 'CNY'
  | 'JPY'
  | 'NOK'
  | 'SEK'
  | 'DKK'
  | 'CZK';

export type ResolvedCurrencyCode = Exclude<CurrencyCode, 'AUTO'>;

export type PriceSource = 'skinport' | 'steam' | 'csfloat';

export type QuickSellMode = 'undercut_cent' | 'exact' | 'percent';

export interface ExtensionSettings {
  language: LanguageSetting;
  currency: CurrencyCode;
  priceSource: PriceSource;
  steamFeePercent: number;
  publisherFeePercent: number;
  defaultAppId: number;
  cacheTtlMinutes: number;
  rateLimitMs: number;
  csfloatApiKey: string;
  floatServerUrl: string;
  pricempireApiKey: string;
  // Feature toggles
  enableInventory: boolean;
  enableStacking: boolean;
  enableQuickSell: boolean;
  enableMarket: boolean;
  enableTradeEvaluator: boolean;
  enableAntiScam: boolean;
  enableProfileBar: boolean;
  // Inventory & selling
  quickSellMode: QuickSellMode;
  quickSellOffsetPercent: number;
  autoLoadPrices: boolean;
  defaultStackDuplicates: boolean;
  showStickerValues: boolean;
  showTradeLocks: boolean;
  // Trade alerts
  tradeImbalanceWarningPercent: number;
  warnOnEmptyReceive: boolean;
  enableTradeNotifications: boolean;
  tradeCheckIntervalMinutes: number;
}

export interface SteamCurrencyMeta {
  id: number;
  code: ResolvedCurrencyCode;
  symbol: string;
  decimals: number;
  symbolAfter: boolean;
}

export interface WearTierMeta {
  code: 'FN' | 'MW' | 'FT' | 'WW' | 'BS';
  nameKey: 'wearFN' | 'wearMW' | 'wearFT' | 'wearWW' | 'wearBS';
  min: number;
  max: number;
  color: string;
}

export interface SteamStickerInfo {
  name: string;
  imageUrl?: string;
  kind: 'sticker' | 'charm';
  estimatedPrice?: number;
}

export interface TradeLockInfo {
  locked: boolean;
  unlockDate?: string; // ISO string for safe serialization
  daysRemaining?: number;
  rawText?: string;
}

export interface ItemDescriptionEntry {
  type?: string;
  value: string;
  color?: string;
}

export interface ItemActionEntry {
  link: string;
  name: string;
}

export interface SteamInventoryItem {
  assetid: string;
  classid: string;
  instanceid: string;
  appid: number;
  contextid: string;
  amount: number;
  market_hash_name: string;
  name: string;
  type: string;
  icon_url: string;
  name_color?: string;
  marketable: boolean;
  tradable: boolean;
  commodity: boolean;
  descriptions?: ItemDescriptionEntry[];
  owner_descriptions?: ItemDescriptionEntry[];
  actions?: ItemActionEntry[];
  market_actions?: ItemActionEntry[];
  market_fee_app?: number;
  publisherFeePercent?: number;
}

export interface SkinportItemEntry {
  min: number | null;
  suggested: number | null;
  median: number | null;
  quantity: number;
  itemPage?: string;
  marketPage?: string;
}

export interface ItemPriceData {
  marketHashName: string;
  appId: number;
  currency: ResolvedCurrencyCode;
  primaryPrice: number | null;
  primarySource: PriceSource | null;
  steamLowest: number | null;
  steamMedian: number | null;
  steamVolume: number | null;
  skinportMin: number | null;
  skinportSuggested: number | null;
  skinportMedian: number | null;
  skinportQty: number | null;
  skinportUrl?: string;
  csfloatLowest: number | null;
  csfloatLowestUsd?: number | null;
  csfloatListingId?: string | null;
  updatedAt: number;
}

export interface FloatInspectData {
  inspectLink: string;
  floatValue: number;
  paintSeed: number | null;
  paintIndex: number | null;
  defIndex: number | null;
  dopplerPhase: string | null;
  minWear: number | null;
  maxWear: number | null;
  stickers?: Array<{ name?: string; wear?: number; slot?: number }>;
  fetchedAt: number;
}

export interface FloatInspectResult {
  ok: boolean;
  data?: FloatInspectData;
  error?: 'rate_limited' | 'server_required' | 'invalid_link' | 'network_error';
  message?: string;
}

export interface PriceQueryItem {
  appId: number;
  marketHashName: string;
}

export interface CacheStats {
  steamEntries: number;
  skinportApps: string[];
  floatEntries: number;
  csfloatEntries?: number;
  approxBytes: number;
}

export interface TradeEvaluation {
  giveCount: number;
  giveValue: number;
  giveUnpriced: number;
  receiveCount: number;
  receiveValue: number;
  receiveUnpriced: number;
  netDiff: number;
  netPercent: number;
  warning: 'none' | 'empty_receive' | 'imbalance';
}

export type RuntimeMessage =
  | {
      type: 'GET_PRICES';
      currency: ResolvedCurrencyCode;
      items: PriceQueryItem[];
      fetchLivePrimary?: boolean;
      fetchLiveSteam?: boolean;
      fetchCsfloat?: boolean;
    }
  | {
      type: 'GET_SKINPORT_BULK';
      appId: number;
      currency: ResolvedCurrencyCode;
      forceRefresh?: boolean;
    }
  | {
      type: 'GET_FLOAT';
      inspectLink: string;
    }
  | {
      type: 'GET_SETTINGS';
    }
  | {
      type: 'UPDATE_SETTINGS';
      patch: Partial<ExtensionSettings>;
    }
  | {
      type: 'GET_CACHE_STATS';
    }
  | {
      type: 'CLEAR_CACHE';
    }
  | {
      type: 'CHECK_TRADE_OFFERS';
    };

export interface BridgeRequest {
  channel: 'SIH_ZEN_BRIDGE';
  direction: 'to-page';
  id: string;
  action:
    | 'GET_PAGE_CONTEXT'
    | 'GET_INVENTORY_STATE'
    | 'LOAD_FULL_INVENTORY'
    | 'SELL_ITEM'
    | 'CANCEL_LISTING'
    | 'GET_MARKET_LISTINGS'
    | 'SET_LISTINGS_PAGE_SIZE'
    | 'GET_TRADE_OFFER_STATE'
    | 'ADD_ITEMS_TO_TRADE';
  payload?: Record<string, unknown>;
}

export interface BridgeResponse {
  channel: 'SIH_ZEN_BRIDGE';
  direction: 'to-content';
  id: string;
  ok: boolean;
  data?: unknown;
  error?: string;
}

export interface PageContextData {
  sessionId: string | null;
  steamId: string | null;
  walletCurrencyId: number | null;
  walletBalance: number | null;
  walletFeeBase: number | null;
  walletPublisherFeePercent: number | null;
  walletFeePercent: number | null;
  profileSteamId: string | null;
  profilePersonaName: string | null;
  countryCode: string | null;
  viewingOwnProfile?: boolean;
  inventoryOwnerSteamId?: string | null;
}

export interface SellItemResponse {
  success: boolean;
  requires_confirmation?: number;
  needs_mobile_confirmation?: boolean;
  needs_email_confirmation?: boolean;
  email_domain?: string;
  message?: string;
}
