import { BRIDGE_CHANNEL } from '../shared/constants';
import type {
  BridgeRequest,
  BridgeResponse,
  PageContextData,
  SellItemResponse,
  SteamInventoryItem,
} from '../shared/types';

interface SteamWindow extends Window {
  __SIH_ZEN_BRIDGE_INSTALLED__?: boolean;
  g_sessionID?: string;
  g_steamID?: string;
  g_strCountryCode?: string;
  g_bViewingOwnProfile?: boolean;
  g_rgWalletInfo?: {
    wallet_currency?: number;
    wallet_balance?: number;
    wallet_fee_base?: string | number;
    wallet_publisher_fee_percent_default?: string | number;
    wallet_fee_percent?: string | number;
  };
  g_rgProfileData?: {
    steamid?: string;
    personaname?: string;
  };
  g_ActiveInventory?: {
    appid?: number;
    m_appid?: number | string;
    contextid?: string;
    m_contextid?: string | number;
    m_owner?: { strSteamId?: string };
    m_cItems?: number;
    m_bFullyLoaded?: boolean;
    m_rgAssets?: Record<string, SteamRawAsset>;
    m_rgDescriptions?: Record<string, SteamRawDescription>;
    rgDescriptions?: Record<string, SteamRawDescription>;
    m_rgChildInventories?: Record<
      string,
      {
        m_rgAssets?: Record<string, SteamRawAsset>;
        m_rgDescriptions?: Record<string, SteamRawDescription>;
        rgDescriptions?: Record<string, SteamRawDescription>;
        m_cItems?: number;
        m_bFullyLoaded?: boolean;
        m_appid?: number | string;
        appid?: number | string;
        m_contextid?: string | number;
        contextid?: string;
      }
    >;
    LoadCompleteInventory?: () => { done?: (cb: () => void) => void; fail?: (cb: () => void) => void } | Promise<unknown>;
    GetItemCount?: () => number;
  };
  g_rgListingInfo?: Record<string, SteamListingInfo>;
  g_rgAssets?: Record<string, Record<string, Record<string, SteamRawAsset>>>;
  g_oSearchResults?: {
    m_cPageSize?: number;
    m_iCurrentPage?: number;
    GoToPage?: (page: number, force?: boolean) => void;
  };
  g_rgCurrentTradeStatus?: {
    me?: { assets?: Array<{ appid: number; contextid: string; assetid: string; amount?: number }> };
    them?: { assets?: Array<{ appid: number; contextid: string; assetid: string; amount?: number }> };
  };
  UserYou?: SteamTradeUser;
  UserThem?: SteamTradeUser;
  MoveItemToTrade?: (el: HTMLElement) => void;
}

interface SteamRawAsset {
  assetid?: string;
  id?: string;
  classid?: string;
  instanceid?: string;
  appid?: number;
  contextid?: string;
  amount?: string | number;
  description?: SteamRawDescription;
  // Direct fallback fields on older Steam structures
  market_hash_name?: string;
  name?: string;
  type?: string;
  icon_url?: string;
  name_color?: string;
  marketable?: number | boolean;
  tradable?: number | boolean;
  commodity?: number | boolean;
  descriptions?: Array<{ type?: string; value: string; color?: string }>;
  owner_descriptions?: Array<{ type?: string; value: string; color?: string }>;
  actions?: Array<{ link: string; name: string }>;
  market_actions?: Array<{ link: string; name: string }>;
  market_fee_app?: number;
}

interface SteamRawDescription {
  market_hash_name?: string;
  name?: string;
  type?: string;
  icon_url?: string;
  name_color?: string;
  marketable?: number | boolean;
  tradable?: number | boolean;
  commodity?: number | boolean;
  descriptions?: Array<{ type?: string; value: string; color?: string }>;
  owner_descriptions?: Array<{ type?: string; value: string; color?: string }>;
  actions?: Array<{ link: string; name: string }>;
  market_actions?: Array<{ link: string; name: string }>;
  market_fee_app?: number;
  market_fee?: string | number;
}

interface SteamListingInfo {
  listingid: string;
  price?: number;
  fee?: number;
  converted_price?: number;
  converted_fee?: number;
  asset?: {
    id: string;
    appid: number;
    contextid: string;
    amount?: string;
  };
}

interface SteamTradeUser {
  strSteamId?: string;
  rgContexts?: Record<
    string,
    Record<
      string,
      {
        inventory?: {
          rgInventory?: Record<string, SteamRawAsset>;
          m_rgAssets?: Record<string, SteamRawAsset>;
        };
      }
    >
  >;
}

const w = window as SteamWindow;

if (!w.__SIH_ZEN_BRIDGE_INSTALLED__) {
  w.__SIH_ZEN_BRIDGE_INSTALLED__ = true;

  function parseFloatOrNull(val: string | number | undefined): number | null {
    if (val === undefined || val === null) return null;
    const n = typeof val === 'number' ? val : Number.parseFloat(val);
    return Number.isFinite(n) ? n : null;
  }

  function detectActiveTabAppId(): number {
    const activeTab = document.querySelector<HTMLElement>('.games_list_tab.active');
    const tabMatch = activeTab?.id.match(/inventory_link_(\d+)/);
    if (tabMatch) return Number.parseInt(tabMatch[1], 10);

    const visibleCtn = document.querySelector<HTMLElement>(
      '#inventories .inventory_ctn:not([style*="display: none"])',
    );
    const ctnMatch = visibleCtn?.id.match(/^inventory_\d+_(\d+)_\d+$/);
    if (ctnMatch) return Number.parseInt(ctnMatch[1], 10);

    return 0;
  }

  function normalizeAsset(
    raw: SteamRawAsset,
    fallbackAppId: number,
    fallbackContextId: string,
    descriptionsMap?: Record<string, SteamRawDescription>,
  ): SteamInventoryItem {
    const descKey = `${raw.classid ?? ''}_${raw.instanceid ?? '0'}`;
    const desc: SteamRawDescription = raw.description ?? descriptionsMap?.[descKey] ?? raw;
    const assetid = String(raw.assetid ?? raw.id ?? '');
    const appid = Number(raw.appid ?? fallbackAppId) || fallbackAppId;
    const contextid = String(raw.contextid ?? fallbackContextId);
    const pubFee =
      desc.market_fee !== undefined ? parseFloatOrNull(desc.market_fee) : null;

    return {
      assetid,
      classid: String(raw.classid ?? ''),
      instanceid: String(raw.instanceid ?? '0'),
      appid,
      contextid,
      amount: Number(raw.amount ?? 1) || 1,
      market_hash_name: desc.market_hash_name ?? desc.name ?? '',
      name: desc.name ?? desc.market_hash_name ?? '',
      type: desc.type ?? '',
      icon_url: desc.icon_url ?? '',
      name_color: desc.name_color,
      marketable: Boolean(Number(desc.marketable ?? 0)),
      tradable: Boolean(Number(desc.tradable ?? 0)),
      commodity: Boolean(Number(desc.commodity ?? 0)),
      descriptions: desc.descriptions,
      owner_descriptions: desc.owner_descriptions,
      actions: desc.actions,
      market_actions: desc.market_actions,
      market_fee_app: desc.market_fee_app,
      publisherFeePercent: pubFee ?? undefined,
    };
  }

  function getPageContext(): PageContextData {
    const wallet = w.g_rgWalletInfo;
    return {
      sessionId: w.g_sessionID ?? null,
      steamId: w.g_steamID ?? null,
      walletCurrencyId: wallet?.wallet_currency ?? null,
      walletBalance: wallet?.wallet_balance ?? null,
      walletFeeBase: parseFloatOrNull(wallet?.wallet_fee_base),
      walletPublisherFeePercent: parseFloatOrNull(wallet?.wallet_publisher_fee_percent_default),
      walletFeePercent: parseFloatOrNull(wallet?.wallet_fee_percent),
      profileSteamId: w.g_rgProfileData?.steamid ?? null,
      profilePersonaName: w.g_rgProfileData?.personaname ?? null,
      countryCode: w.g_strCountryCode ?? null,
      viewingOwnProfile: Boolean(w.g_bViewingOwnProfile),
      inventoryOwnerSteamId: w.g_ActiveInventory?.m_owner?.strSteamId ?? w.UserYou?.strSteamId ?? null,
    };
  }

  function getInventoryState() {
    const inv = w.g_ActiveInventory;
    if (!inv) {
      return { ready: false, appId: 0, contextId: '2', ownerSteamId: null, loadedCount: 0, totalCount: 0, fullyLoaded: false, items: [] as SteamInventoryItem[] };
    }

    let appId = Number(inv.m_appid ?? inv.appid ?? 0) || detectActiveTabAppId();
    const contextId = String(inv.m_contextid ?? inv.contextid ?? '2');
    const ownerSteamId = inv.m_owner?.strSteamId ?? w.g_rgProfileData?.steamid ?? w.g_steamID ?? null;
    const rootDescs = inv.m_rgDescriptions ?? inv.rgDescriptions;
    const items: SteamInventoryItem[] = [];
    const seen = new Set<string>();

    const collectAssets = (
      assets: Record<string, SteamRawAsset> | undefined,
      aId: number,
      ctxId: string,
      descs?: Record<string, SteamRawDescription>,
    ) => {
      if (!assets) return;
      for (const raw of Object.values(assets)) {
        if (!raw) continue;
        const normalized = normalizeAsset(raw, aId, ctxId, descs ?? rootDescs);
        if (!normalized.assetid || seen.has(`${normalized.contextid}:${normalized.assetid}`)) continue;
        seen.add(`${normalized.contextid}:${normalized.assetid}`);
        items.push(normalized);
      }
    };

    collectAssets(inv.m_rgAssets, appId, contextId, rootDescs);
    if (inv.m_rgChildInventories) {
      for (const child of Object.values(inv.m_rgChildInventories)) {
        const childAppId = Number(child.m_appid ?? child.appid ?? appId) || appId;
        const childCtxId = String(child.m_contextid ?? child.contextid ?? contextId);
        const childDescs = child.m_rgDescriptions ?? child.rgDescriptions ?? rootDescs;
        collectAssets(child.m_rgAssets, childAppId, childCtxId, childDescs);
      }
    }

    if (appId === 0 && items.length > 0 && items[0].appid > 0) {
      appId = items[0].appid;
    }

    let totalCount = inv.m_cItems ?? items.length;
    if (typeof inv.GetItemCount === 'function') {
      try {
        totalCount = inv.GetItemCount();
      } catch {
        // ignore
      }
    }

    return {
      ready: true,
      appId,
      contextId,
      ownerSteamId,
      loadedCount: items.length,
      totalCount,
      fullyLoaded: Boolean(inv.m_bFullyLoaded),
      items,
    };
  }

  async function loadFullInventory() {
    const inv = w.g_ActiveInventory;
    if (!inv || typeof inv.LoadCompleteInventory !== 'function') {
      return getInventoryState();
    }

    await new Promise<void>((resolve) => {
      const deferred = inv.LoadCompleteInventory?.();
      if (!deferred) {
        resolve();
        return;
      }
      if (typeof (deferred as Promise<unknown>).then === 'function') {
        (deferred as Promise<unknown>).then(() => resolve(), () => resolve());
      } else if (typeof (deferred as { done?: (cb: () => void) => void }).done === 'function') {
        const jq = deferred as { done?: (cb: () => void) => void; fail?: (cb: () => void) => void };
        jq.done?.(() => resolve());
        jq.fail?.(() => resolve());
      } else {
        resolve();
      }
    });

    return getInventoryState();
  }

  async function sellItem(payload: Record<string, unknown>): Promise<SellItemResponse> {
    const sessionId = w.g_sessionID;
    if (!sessionId) {
      return { success: false, message: 'Missing Steam sessionid. Please sign in to Steam.' };
    }

    const params = new URLSearchParams({
      sessionid: sessionId,
      appid: String(payload.appid ?? ''),
      contextid: String(payload.contextid ?? '2'),
      assetid: String(payload.assetid ?? ''),
      amount: String(payload.amount ?? 1),
      // IMPORTANT: Steam expects seller-receives price in minor currency units (cents).
      price: String(payload.sellerReceivesCents ?? ''),
    });

    const res = await fetch('https://steamcommunity.com/market/sellitem/', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: params.toString(),
    });

    const data = (await res.json().catch(() => null)) as SellItemResponse | null;
    if (!data) {
      return { success: false, message: `HTTP ${res.status}` };
    }
    return data;
  }

  async function cancelListing(payload: Record<string, unknown>): Promise<{ success: boolean; message?: string }> {
    const sessionId = w.g_sessionID;
    const listingId = String(payload.listingId ?? '');
    if (!sessionId || !listingId) {
      return { success: false, message: 'Missing sessionid or listingId.' };
    }

    const params = new URLSearchParams({ sessionid: sessionId });
    const res = await fetch(`https://steamcommunity.com/market/removelisting/${encodeURIComponent(listingId)}`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: params.toString(),
    });

    if (!res.ok) {
      return { success: false, message: `HTTP ${res.status}` };
    }
    return { success: true };
  }

  function getMarketListings() {
    const listingInfo = w.g_rgListingInfo ?? {};
    const assetsMap = w.g_rgAssets ?? {};
    const listings: Array<{
      listingId: string;
      assetId: string;
      appId: number;
      contextId: string;
      priceCents: number | null;
      feeCents: number | null;
      inspectLink: string | null;
      marketHashName: string;
      stickers: Array<{ type?: string; value: string }>;
    }> = [];

    for (const [listingId, info] of Object.entries(listingInfo)) {
      const assetRef = info.asset;
      if (!assetRef) continue;
      const appAssets = assetsMap[String(assetRef.appid)]?.[String(assetRef.contextid)];
      const asset = appAssets?.[String(assetRef.id)];
      const desc = asset?.description ?? asset;
      const actions = [...(asset?.actions ?? []), ...(desc?.actions ?? []), ...(asset?.market_actions ?? []), ...(desc?.market_actions ?? [])];
      let inspectLink: string | null = null;
      for (const act of actions) {
        if (act.link && act.link.includes('csgo_econ_action_preview')) {
          inspectLink = act.link
            .replace('%listingid%', listingId)
            .replace('%assetid%', String(assetRef.id));
          break;
        }
      }

      const convertedPrice = info.converted_price;
      const convertedFee = info.converted_fee;
      const priceCents =
        typeof convertedPrice === 'number' && typeof convertedFee === 'number'
          ? convertedPrice + convertedFee
          : typeof info.price === 'number' && typeof info.fee === 'number'
            ? info.price + info.fee
            : null;

      listings.push({
        listingId,
        assetId: String(assetRef.id),
        appId: Number(assetRef.appid),
        contextId: String(assetRef.contextid),
        priceCents,
        feeCents: convertedFee ?? info.fee ?? null,
        inspectLink,
        marketHashName: desc?.market_hash_name ?? desc?.name ?? '',
        stickers: desc?.descriptions ?? [],
      });
    }

    return {
      listings,
      pageSize: w.g_oSearchResults?.m_cPageSize ?? 10,
    };
  }

  function setListingsPageSize(payload: Record<string, unknown>) {
    const size = Math.max(10, Math.min(100, Number(payload.pageSize ?? 10)));
    if (w.g_oSearchResults && typeof w.g_oSearchResults.GoToPage === 'function') {
      w.g_oSearchResults.m_cPageSize = size;
      w.g_oSearchResults.GoToPage(0, true);
      return { ok: true, pageSize: size };
    }
    return { ok: false, pageSize: size };
  }

  function collectUserTradeAssets(user: SteamTradeUser | undefined): Record<string, SteamInventoryItem> {
    const map: Record<string, SteamInventoryItem> = {};
    if (!user?.rgContexts) return map;
    for (const [appIdStr, contexts] of Object.entries(user.rgContexts)) {
      const appId = Number(appIdStr);
      for (const [ctxId, ctx] of Object.entries(contexts)) {
        const inv = ctx.inventory;
        const assets = inv?.rgInventory ?? inv?.m_rgAssets;
        if (!assets) continue;
        for (const raw of Object.values(assets)) {
          if (!raw) continue;
          const item = normalizeAsset(raw, appId, ctxId);
          map[`${item.appid}_${item.contextid}_${item.assetid}`] = item;
        }
      }
    }
    return map;
  }

  function getTradeOfferState() {
    const status = w.g_rgCurrentTradeStatus;
    const youAssets = collectUserTradeAssets(w.UserYou);
    const themAssets = collectUserTradeAssets(w.UserThem);

    // Fallback to g_rgAssets on incoming/read-only trade offers
    if (w.g_rgAssets) {
      for (const [appIdStr, contexts] of Object.entries(w.g_rgAssets)) {
        const appId = Number(appIdStr);
        for (const [ctxId, assets] of Object.entries(contexts)) {
          for (const raw of Object.values(assets)) {
            if (!raw) continue;
            const item = normalizeAsset(raw, appId, ctxId);
            const key = `${item.appid}_${item.contextid}_${item.assetid}`;
            if (!youAssets[key]) youAssets[key] = item;
            if (!themAssets[key]) themAssets[key] = item;
          }
        }
      }
    }

    const meIds = (status?.me?.assets ?? []).map((a) => `${a.appid}_${a.contextid}_${a.assetid}`);
    const themIds = (status?.them?.assets ?? []).map((a) => `${a.appid}_${a.contextid}_${a.assetid}`);

    return {
      youSteamId: w.UserYou?.strSteamId ?? w.g_steamID ?? null,
      themSteamId: w.UserThem?.strSteamId ?? null,
      meSlotKeys: meIds,
      themSlotKeys: themIds,
      youAssets,
      themAssets,
    };
  }

  function addItemsToTrade(payload: Record<string, unknown>) {
    const domIds = Array.isArray(payload.domIds) ? (payload.domIds as string[]) : [];
    let added = 0;
    for (const id of domIds) {
      const el = document.getElementById(id);
      if (el && typeof w.MoveItemToTrade === 'function') {
        try {
          w.MoveItemToTrade(el);
          added += 1;
        } catch {
          // ignore
        }
      }
    }
    return { added };
  }

  function sendResponse(id: string, ok: boolean, data?: unknown, error?: string) {
    const msg: BridgeResponse = {
      channel: BRIDGE_CHANNEL,
      direction: 'to-content',
      id,
      ok,
      data,
      error,
    };
    window.postMessage(msg, window.location.origin);
  }

  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== window) return;
    const req = event.data as BridgeRequest | undefined;
    if (!req || req.channel !== BRIDGE_CHANNEL || req.direction !== 'to-page') return;

    const handle = async () => {
      switch (req.action) {
        case 'GET_PAGE_CONTEXT':
          return getPageContext();
        case 'GET_INVENTORY_STATE':
          return getInventoryState();
        case 'LOAD_FULL_INVENTORY':
          return loadFullInventory();
        case 'SELL_ITEM':
          return sellItem(req.payload ?? {});
        case 'CANCEL_LISTING':
          return cancelListing(req.payload ?? {});
        case 'GET_MARKET_LISTINGS':
          return getMarketListings();
        case 'SET_LISTINGS_PAGE_SIZE':
          return setListingsPageSize(req.payload ?? {});
        case 'GET_TRADE_OFFER_STATE':
          return getTradeOfferState();
        case 'ADD_ITEMS_TO_TRADE':
          return addItemsToTrade(req.payload ?? {});
        default:
          throw new Error(`Unknown bridge action: ${String(req.action)}`);
      }
    };

    handle()
      .then((data) => sendResponse(req.id, true, data))
      .catch((err) => sendResponse(req.id, false, undefined, err instanceof Error ? err.message : String(err)));
  });
}
