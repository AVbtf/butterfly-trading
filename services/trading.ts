/**
 * services/trading.ts
 *
 * Trading service for Butterfly Trading.
 *
 * Unlike services/account.ts (mock), this talks to the LIVE backend: the
 * deployed `alpaca-trading` Supabase edge function. Reads and writes are routed
 * through that function (service-role) so the app never depends on RLS policies
 * or a particular auth session for trading data.
 *
 * Backend actions used (see supabase/functions/alpaca-trading/index.ts):
 *   get_portfolio    — cash, holdings, matched-donation impact
 *   place_order      — submit a buy/sell (requires account_id + notional_gbp)
 *   get_latest_bar   — latest price for a symbol (for cost estimates)
 *   get_bars         — historical price bars for a symbol (for the price chart)
 *
 * NOTE on account_id: the app's account layer is still mock, so there is no
 * real account_id flowing from the UI yet. getActiveAccountId() derives it from
 * the authenticated session where one exists, and otherwise falls back to the
 * seeded dev account so the UI is testable against real data. Remove the dev
 * fallback once accountService is wired to the real `accounts` table.
 */

import { supabase } from '../lib/supabase';

// ─── Types ────────────────────────────────────────────────────────────────────

export type OrderSide = 'buy' | 'sell';

export interface Holding {
  positionId: string;
  productId: string;
  ticker: string | null;
  name: string | null;
  quantity: number;
  avgCostGbp: number;
  /** Last value written on a fill; may be null for buy-created positions. */
  currentValueGbp: number | null;
  /** Matched-donation impact attributed to this holding (GBP). */
  impactGbp: number;
}

export interface Portfolio {
  cashBalance: number;
  currency: string;
  holdings: Holding[];
  totalImpactGbp: number;
}

export interface StatementTrade {
  date: string;
  side: 'buy' | 'sell';
  ticker: string | null;
  name: string | null;
  quantity: number;
  fillPrice: number | null;
  notionalGbp: number | null;
  commissionGbp: number | null;
  pnlGbp: number | null;
  donation: { amountGbp: number; trigger: string; status: string } | null;
}

export interface StatementCashMovement {
  date: string;
  kind: string;
  amountGbp: number;
  balanceAfterGbp: number;
  note: string | null;
}

export interface StatementDonation {
  date: string;
  amountGbp: number;
  trigger: string;
  status: string;
  ticker: string | null;
}

export interface StatementData {
  accountId: string;
  currency: string;
  generatedAt: string;
  summary: {
    currentCash: number;
    totalDeposited: number;
    totalWithdrawn: number;
    totalInvested: number;
    totalRealisedPnl: number;
    totalDonated: number;
    tradeCount: number;
    donationCount: number;
  };
  cashMovements: StatementCashMovement[];
  trades: StatementTrade[];
  donations: StatementDonation[];
}

export interface ImpactCampaignNgo {
  ngoId: string;
  registeredName: string;
  logoUrl: string | null;
  accentColor: string | null;
  verified: boolean;
  sdgFocus: number[];
}
export interface ImpactCampaign {
  campaignId: string;
  title: string;
  description: string;
  sdgTags: number[];
  targetAmountGbp: number;
  raisedAmountGbp: number;
  imageUrl: string | null;
  ngo: ImpactCampaignNgo | null;
}
export interface ImpactOverview {
  wallet: { generated: number; directed: number; available: number };
  campaigns: ImpactCampaign[];
}

export interface CampaignDetail {
  campaignId: string;
  title: string;
  description: string;
  sdgTags: number[];
  targetAmountGbp: number;
  raisedAmountGbp: number;
  imageUrl: string | null;
  status: string;
  ngo: {
    ngoId: string; registeredName: string; logoUrl: string | null;
    accentColor: string | null; verified: boolean; mission: string | null; sdgFocus: number[];
  } | null;
}

export interface AdminAccount {
  accountId: string;
  type: string;
  cashBalance: number;
  currency: string;
  status: string;
  createdAt: string;
}

export interface AdminOrder {
  orderId: string;
  accountId: string;
  ticker: string | null;
  side: string;
  quantity: number;
  fillPrice: number | null;
  notionalGbp: number | null;
  commissionGbp: number | null;
  pnlGbp: number | null;
  status: string;
  date: string;
}

export interface AdminPosition {
  positionId: string;
  accountId: string;
  ticker: string | null;
  quantity: number;
  avgCostGbp: number;
  currentValueGbp: number | null;
  unrealisedPnl: number | null;
  updatedAt: string;
}

export interface AdminOverview {
  generatedAt: string;
  summary: {
    accountCount: number;
    orderCount: number;
    positionCount: number;
    totalDonated: number;
  };
  accounts: AdminAccount[];
  orders: AdminOrder[];
  positions: AdminPosition[];
}

export interface PlaceOrderParams {
  accountId: string;
  symbol: string;
  qty: number;
  side: OrderSide;
  /** Indicative GBP value shown to the user at review (qty × displayed price). */
  notionalGbp: number;
}

export interface PlaceOrderResult {
  /** Our orders.order_id for the persisted order row. */
  butterflyOrderId: string;
  /** Raw Alpaca order id (broker_order_ref). */
  brokerOrderRef: string;
  status: string;
}

/** Supported chart ranges (UI). */
export type PriceRange = '1W' | '1M' | '3M' | '1Y';

/** A single OHLC price bar. Timestamp is ISO 8601. */
export interface PriceBar {
  t: string;
  o: number;
  h: number;
  l: number;
  c: number;
}

// ─── Dev fallback ───────────────────────────────────────────────────────────
// The seeded test account from backend testing. Used only when there is no
// authenticated session yet (mock account layer). DELETE once auth+accounts
// are real.
const DEV_ACCOUNT_ID = 'bd2cfffe-20b3-4e93-91ff-42b44715360a';

// Maps a UI range to an Alpaca bar timeframe + how many bars to request.
// Tune these alongside the get_bars action once it's deployed.
const RANGE_CONFIG: Record<PriceRange, { timeframe: string; limit: number }> = {
  '1W': { timeframe: '1Hour', limit: 56 },
  '1M': { timeframe: '1Day', limit: 30 },
  '3M': { timeframe: '1Day', limit: 90 },
  '1Y': { timeframe: '1Week', limit: 52 },
};

// ─── Edge-function helper ─────────────────────────────────────────────────────

/**
 * Invokes an `alpaca-trading` action and normalises the response.
 *
 * The function wraps successful action results as `{ data: <result> }` and
 * returns `{ error: <message> }` with a non-2xx status on failure. This unwraps
 * the nested data and surfaces the function's own error message.
 */
async function invokeAction<T>(action: string, params: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('alpaca-trading', {
    body: { action, ...params },
  });

  if (error) {
    let message = error.message;
    // Read the function's `{ error }` body off the failed response, if present.
    try {
      const ctx = (error as { context?: { json?: () => Promise<{ error?: string }> } }).context;
      const body = await ctx?.json?.();
      if (body?.error) message = body.error;
    } catch {
      // fall back to error.message
    }
    throw new Error(message);
  }

  // Action route nests its payload under `data`.
  return ((data as { data?: T })?.data ?? (data as T));
}

// ─── Service ──────────────────────────────────────────────────────────────────

export const tradingService = {
  /**
   * Resolves the account_id to trade/read against.
   * Prefers the authenticated user's account; falls back to the seeded dev
   * account when there is no session (mock account layer).
   */
  async getActiveAccountId(): Promise<string> {
    // ⚠️ TEMP: view seeded data — REMOVE this line to use the real logged-in account.
    return DEV_ACCOUNT_ID;

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const { data } = await supabase
          .from('accounts')
          .select('account_id')
          .eq('user_id', user.id)
          .eq('status', 'active')
          .limit(1)
          .maybeSingle();
        if (data?.account_id) return data.account_id as string;
      }
    } catch {
      // fall through to dev fallback
    }
    console.warn('[trading] no session account — using DEV_ACCOUNT_ID fallback');
    return DEV_ACCOUNT_ID;
  },

  /** Fetches cash, holdings, and matched-donation impact for an account. */
  async getPortfolio(accountId: string): Promise<Portfolio> {
    const data = await invokeAction<{
      cash_balance: number;
      currency: string;
      total_impact_gbp: number;
      holdings: Array<{
        position_id: string;
        product_id: string;
        ticker: string | null;
        name: string | null;
        quantity: number;
        avg_cost_gbp: number;
        current_value_gbp: number | null;
        impact_gbp: number;
      }>;
    }>('get_portfolio', { account_id: accountId });

    return {
      cashBalance: data.cash_balance,
      currency: data.currency,
      totalImpactGbp: data.total_impact_gbp,
      holdings: data.holdings.map((h) => ({
        positionId: h.position_id,
        productId: h.product_id,
        ticker: h.ticker,
        name: h.name,
        quantity: h.quantity,
        avgCostGbp: h.avg_cost_gbp,
        currentValueGbp: h.current_value_gbp,
        impactGbp: h.impact_gbp,
      })),
    };
  },

  /** Combined account + impact statement payload (all history). */
  async getStatementData(accountId: string): Promise<StatementData> {
    const data = await invokeAction<{
      account_id: string;
      currency: string;
      generated_at: string;
      summary: {
        current_cash: number;
        total_deposited: number;
        total_withdrawn: number;
        total_invested: number;
        total_realised_pnl: number;
        total_donated: number;
        trade_count: number;
        donation_count: number;
      };
      cash_movements: Array<{
        date: string; kind: string; amount_gbp: number;
        balance_after_gbp: number; note: string | null;
      }>;
      trades: Array<{
        date: string; side: 'buy' | 'sell'; ticker: string | null;
        name: string | null; quantity: number; fill_price: number | null;
        notional_gbp: number | null; commission_gbp: number | null;
        pnl_gbp: number | null;
        donation: { amount_gbp: number; trigger: string; status: string } | null;
      }>;
      donations: Array<{
        date: string; amount_gbp: number; trigger: string;
        status: string; ticker: string | null;
      }>;
    }>('get_statement_data', { account_id: accountId });

    return {
      accountId: data.account_id,
      currency: data.currency,
      generatedAt: data.generated_at,
      summary: {
        currentCash: data.summary.current_cash,
        totalDeposited: data.summary.total_deposited,
        totalWithdrawn: data.summary.total_withdrawn,
        totalInvested: data.summary.total_invested,
        totalRealisedPnl: data.summary.total_realised_pnl,
        totalDonated: data.summary.total_donated,
        tradeCount: data.summary.trade_count,
        donationCount: data.summary.donation_count,
      },
      cashMovements: data.cash_movements.map((m) => ({
        date: m.date, kind: m.kind, amountGbp: m.amount_gbp,
        balanceAfterGbp: m.balance_after_gbp, note: m.note,
      })),
      trades: data.trades.map((t) => ({
        date: t.date, side: t.side, ticker: t.ticker, name: t.name,
        quantity: t.quantity, fillPrice: t.fill_price,
        notionalGbp: t.notional_gbp, commissionGbp: t.commission_gbp,
        pnlGbp: t.pnl_gbp,
        donation: t.donation
          ? { amountGbp: t.donation.amount_gbp, trigger: t.donation.trigger, status: t.donation.status }
          : null,
      })),
      donations: data.donations.map((d) => ({
        date: d.date, amountGbp: d.amount_gbp, trigger: d.trigger,
        status: d.status, ticker: d.ticker,
      })),
    };
  },

  /** Impact tab: wallet (generated − directed) + active campaigns with NGO branding. */
  async getImpactOverview(accountId: string): Promise<ImpactOverview> {
    const data = await invokeAction<{
      wallet: { generated: number; directed: number; available: number };
      campaigns: Array<{
        campaign_id: string; title: string; description: string;
        sdg_tags: number[]; target_amount_gbp: number; raised_amount_gbp: number;
        image_url: string | null;
        ngo: {
          ngo_id: string; registered_name: string; logo_url: string | null;
          accent_color: string | null; verified: boolean; sdg_focus: number[];
        } | null;
      }>;
    }>('get_impact_overview', { account_id: accountId });

    return {
      wallet: data.wallet,
      campaigns: data.campaigns.map((c) => ({
        campaignId: c.campaign_id, title: c.title, description: c.description,
        sdgTags: c.sdg_tags ?? [], targetAmountGbp: c.target_amount_gbp,
        raisedAmountGbp: c.raised_amount_gbp, imageUrl: c.image_url,
        ngo: c.ngo ? {
          ngoId: c.ngo.ngo_id, registeredName: c.ngo.registered_name,
          logoUrl: c.ngo.logo_url, accentColor: c.ngo.accent_color,
          verified: c.ngo.verified, sdgFocus: c.ngo.sdg_focus ?? [],
        } : null,
      })),
    };
  },

  /** Full detail for one campaign + NGO (incl. mission) + this account's contribution. */
  async getCampaignDetail(
    campaignId: string, accountId?: string,
  ): Promise<{ campaign: CampaignDetail; yourContributionGbp: number }> {
    const data = await invokeAction<{
      campaign: {
        campaign_id: string; title: string; description: string; sdg_tags: number[];
        target_amount_gbp: number; raised_amount_gbp: number; image_url: string | null; status: string;
        ngo: {
          ngo_id: string; registered_name: string; logo_url: string | null; accent_color: string | null;
          verified: boolean; mission: string | null; sdg_focus: number[];
        } | null;
      };
      your_contribution_gbp: number;
    }>('get_campaign_detail', { campaign_id: campaignId, account_id: accountId });

    const c = data.campaign;
    return {
      campaign: {
        campaignId: c.campaign_id, title: c.title, description: c.description,
        sdgTags: c.sdg_tags ?? [], targetAmountGbp: c.target_amount_gbp,
        raisedAmountGbp: c.raised_amount_gbp, imageUrl: c.image_url, status: c.status,
        ngo: c.ngo ? {
          ngoId: c.ngo.ngo_id, registeredName: c.ngo.registered_name, logoUrl: c.ngo.logo_url,
          accentColor: c.ngo.accent_color, verified: c.ngo.verified, mission: c.ngo.mission,
          sdgFocus: c.ngo.sdg_focus ?? [],
        } : null,
      },
      yourContributionGbp: data.your_contribution_gbp,
    };
  },

  /** Directs wallet funds across campaigns. allocations: [{campaignId, amountGbp}]. */
  async directImpact(
    accountId: string,
    allocations: { campaignId: string; amountGbp: number }[],
  ): Promise<{ directedTotal: number; directedCount: number; wallet: { generated: number; directed: number; available: number } }> {
    const data = await invokeAction<{
      ok: boolean; directed_total: number; directed_count: number;
      wallet: { generated: number; directed: number; available: number };
    }>('direct_impact', {
      account_id: accountId,
      allocations: allocations.map((a) => ({ campaign_id: a.campaignId, amount_gbp: a.amountGbp })),
    });
    return { directedTotal: data.directed_total, directedCount: data.directed_count, wallet: data.wallet };
  },

  /** Dev-only cross-account admin overview (all accounts, orders, positions). */
  async getAdminOverview(): Promise<AdminOverview> {
    const data = await invokeAction<{
      generated_at: string;
      summary: { account_count: number; order_count: number; position_count: number; total_donated: number };
      accounts: Array<{ account_id: string; type: string; cash_balance: number; currency: string; status: string; created_at: string }>;
      orders: Array<{ order_id: string; account_id: string; ticker: string | null; side: string; quantity: number; fill_price: number | null; notional_gbp: number | null; commission_gbp: number | null; pnl_gbp: number | null; status: string; date: string }>;
      positions: Array<{ position_id: string; account_id: string; ticker: string | null; quantity: number; avg_cost_gbp: number; current_value_gbp: number | null; unrealised_pnl: number | null; updated_at: string }>;
    }>('get_admin_overview', {});

    return {
      generatedAt: data.generated_at,
      summary: {
        accountCount: data.summary.account_count,
        orderCount: data.summary.order_count,
        positionCount: data.summary.position_count,
        totalDonated: data.summary.total_donated,
      },
      accounts: data.accounts.map((a) => ({
        accountId: a.account_id, type: a.type, cashBalance: a.cash_balance,
        currency: a.currency, status: a.status, createdAt: a.created_at,
      })),
      orders: data.orders.map((o) => ({
        orderId: o.order_id, accountId: o.account_id, ticker: o.ticker, side: o.side,
        quantity: o.quantity, fillPrice: o.fill_price, notionalGbp: o.notional_gbp,
        commissionGbp: o.commission_gbp, pnlGbp: o.pnl_gbp, status: o.status, date: o.date,
      })),
      positions: data.positions.map((p) => ({
        positionId: p.position_id, accountId: p.account_id, ticker: p.ticker,
        quantity: p.quantity, avgCostGbp: p.avg_cost_gbp, currentValueGbp: p.current_value_gbp,
        unrealisedPnl: p.unrealised_pnl, updatedAt: p.updated_at,
      })),
    };
  },

  /**
   * Submits a buy or sell order.
   * Backend submits to Alpaca, then persists an orders row; the fill arrives
   * later via the webhook (position + donation effects).
   */
  async placeOrder(params: PlaceOrderParams): Promise<PlaceOrderResult> {
    const data = await invokeAction<{
      butterfly_order_id: string;
      id: string;
      status: string;
    }>('place_order', {
      account_id: params.accountId,
      symbol: params.symbol,
      qty: params.qty,
      side: params.side,
      notional_gbp: params.notionalGbp,
    });

    return {
      butterflyOrderId: data.butterfly_order_id,
      brokerOrderRef: data.id,
      status: data.status,
    };
  },

  /**
   * Latest price for a symbol, used to estimate order cost on the review screen.
   * Returns null if the market-data endpoint can't price the symbol (e.g. LSE
   * tickers on the US paper endpoint) — callers should degrade gracefully.
   */
  async getLatestPrice(symbol: string): Promise<number | null> {
    try {
      const bar = await invokeAction<{ bar?: { c?: number } }>('get_latest_bar', { symbol });
      const close = bar?.bar?.c;
      return typeof close === 'number' ? close : null;
    } catch {
      return null;
    }
  },

  /**
   * Historical price bars for a symbol over a UI range, used to draw the product
   * price chart. Calls the `get_bars` edge action (Alpaca historical bars).
   *
   * Returns [] when the market-data endpoint can't serve the symbol (e.g. LSE
   * tickers on the US paper endpoint) so callers can fall back to an empty/mock
   * state.
   *
   * NOTE: requires a `get_bars` action to be added to the alpaca-trading edge
   * function and deployed. Until then this resolves to [].
   */
  async getPriceHistory(symbol: string, range: PriceRange): Promise<PriceBar[]> {
    const { timeframe, limit } = RANGE_CONFIG[range];
    try {
      const res = await invokeAction<{ bars?: PriceBar[] }>('get_bars', {
        symbol,
        timeframe,
        limit,
      });
      return res?.bars ?? [];
    } catch {
      return [];
    }
  },

  /**
   * Deposit (positive) or withdraw (negative) demo cash.
   * Calls the adjust_cash edge action → atomic RPC (balance + audit row).
   * Server enforces £1–£100,000 per movement and sufficient funds.
   */
  async adjustCash(
    accountId: string,
    amountGbp: number,
    note?: string,
  ): Promise<{ newBalance: number; transactionId: string }> {
    const data = await invokeAction<{ new_balance: number; transaction_id: string }>(
      'adjust_cash',
      { account_id: accountId, amount_gbp: amountGbp, note: note ?? null },
    );
    return { newBalance: data.new_balance, transactionId: data.transaction_id };
  },
};