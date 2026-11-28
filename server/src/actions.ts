// Actions for Polaris OTC — a crypto OTC marketplace (airdrop points,
// whitelist, NFTs) with deal rooms, buyer–seller chat, an AI Admin that
// verifies evidence, and fund releases that wait for multisig owner approval.

import {
defineAction,
z,
type ActionsModule,
type Ctx,
} from "@hatch/space-sdk";
import { asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";

function getDb(ctx: Ctx) {
  return ctx.db<typeof schema>();
}
type Db = ReturnType<typeof getDb>;

const categoryEnum = z.enum(["points", "whitelist", "nft", "premarket"]);
const currencyEnum = z.enum(["USDT", "USDC", "SOL", "ETH"]);
const dealStatusEnum = z.enum([
  "awaiting_payment",
  "payment_review",
  "paid_escrow",
  "collateral_review",
  "delivered",
  "confirmed",
  "disputed",
  "released",
  "refunded",
  "cancelled",
  "awaiting_tge",
  "settlement_window",
  "compensated",
]);

const listingShape = z.object({
  id: z.number(),
  title: z.string(),
  category: categoryEnum,
  project: z.string(),
  amount: z.number(),
  unit: z.string(),
  price: z.number(),
  currency: currencyEnum,
  chain: z.string(),
  seller_name: z.string(),
  description: z.string(),
  token_symbol: z.string(),
  est_tge: z.string(),
  collateral_amount: z.number(),
  collateral_currency: z.string(),
  status: z.enum(["active", "in_deal", "sold", "cancelled"]),
  created_at: z.string(),
});

const offerShape = z.object({
  id: z.number(),
  listing_id: z.number(),
  buyer_name: z.string(),
  price: z.number(),
  message: z.string(),
  status: z.enum(["pending", "accepted", "rejected"]),
  created_at: z.string(),
});

const dealShape = z.object({
  id: z.number(),
  listing_id: z.number(),
  listing_title: z.string(),
  category: categoryEnum,
  buyer_name: z.string(),
  seller_name: z.string(),
  price: z.number(),
  currency: currencyEnum,
  status: dealStatusEnum,
  payment_tx: z.string(),
  payment_chain: z.enum(["ethereum", "solana", "sepolia", ""]),
  payment_amount: z.number(),
  fee_percent: z.number(),
  fee_amount: z.number(),
  total_amount: z.number(),
  payer_wallet: z.string(),
  payment_state: z.enum(["", "pending", "verified", "rejected"]),
  payment_confirmations: z.number(),
  payment_verified_by: z.string(),
  payment_admin_note: z.string(),
  collateral_state: z.enum(["", "pending", "verified", "rejected"]),
  collateral_confirmations: z.number(),
  collateral_verified_by: z.string(),
  collateral_admin_note: z.string(),
  token_contract: z.string(),
  tge_evidence: z.string(),
  buyer_receive_wallet: z.string(),
  delivery_deadline: z.string(),
  delivery_proof: z.string(),
  dispute_reason: z.string(),
  collateral_amount: z.number(),
  collateral_currency: z.string(),
  collateral_tx: z.string(),
  tge_date: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
});

const messageShape = z.object({
  id: z.number(),
  deal_id: z.number(),
  sender_role: z.enum(["buyer", "seller", "ai", "system"]),
  sender_name: z.string(),
  body: z.string(),
  created_at: z.string(),
});

type ListingRow = typeof schema.listings.$inferSelect;
type OfferRow = typeof schema.offers.$inferSelect;
type DealRow = typeof schema.deals.$inferSelect;
type MessageRow = typeof schema.messages.$inferSelect;

function toListing(row: ListingRow): z.infer<typeof listingShape> {
  return {
    id: row.id,
    title: row.title,
    category: row.category,
    project: row.project,
    amount: row.amount,
    unit: row.unit,
    price: row.price,
    currency: row.currency,
    chain: row.chain,
    seller_name: row.sellerName,
    description: row.description,
    token_symbol: row.tokenSymbol,
    est_tge: row.estTge,
    collateral_amount: row.collateralAmount,
    collateral_currency: row.collateralCurrency,
    status: row.status,
    created_at: row.createdAt.toISOString(),
  };
}

function toOffer(row: OfferRow): z.infer<typeof offerShape> {
  return {
    id: row.id,
    listing_id: row.listingId,
    buyer_name: row.buyerName,
    price: row.price,
    message: row.message,
    status: row.status,
    created_at: row.createdAt.toISOString(),
  };
}

function toDeal(
  row: DealRow,
  listingTitle: string,
  category: z.infer<typeof categoryEnum> = "points",
): z.infer<typeof dealShape> {
  return {
    id: row.id,
    listing_id: row.listingId,
    listing_title: listingTitle,
    category,
    buyer_name: row.buyerName,
    seller_name: row.sellerName,
    price: row.price,
    currency: row.currency,
    status: row.status,
    payment_tx: row.paymentTx,
    payment_chain: row.paymentChain,
    payment_amount: row.paymentAmount,
    fee_percent: row.feePercent,
    fee_amount: row.feeAmount,
    total_amount: row.totalAmount,
    payer_wallet: row.payerWallet,
    // Legacy rows recorded before the verification hardening carry no
    // verification state; a recorded tx on such a row is reported as
    // verified so old deals keep reading as funded/locked.
    payment_state:
      row.paymentState !== ""
        ? row.paymentState
        : row.paymentTx !== ""
          ? "verified"
          : "",
    payment_confirmations: row.paymentConfirmations,
    payment_verified_by: row.paymentVerifiedBy,
    payment_admin_note: row.paymentAdminNote,
    collateral_state:
      row.collateralState !== ""
        ? row.collateralState
        : row.collateralTx !== ""
          ? "verified"
          : "",
    collateral_confirmations: row.collateralConfirmations,
    collateral_verified_by: row.collateralVerifiedBy,
    collateral_admin_note: row.collateralAdminNote,
    token_contract: row.tokenContract,
    tge_evidence: row.tgeEvidence,
    buyer_receive_wallet: row.buyerReceiveWallet,
    delivery_deadline: row.deliveryDeadline,
    delivery_proof: row.deliveryProof,
    dispute_reason: row.disputeReason,
    collateral_amount: row.collateralAmount,
    collateral_currency: row.collateralCurrency,
    collateral_tx: row.collateralTx,
    tge_date: row.tgeDate,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

function toMessage(row: MessageRow): z.infer<typeof messageShape> {
  return {
    id: row.id,
    deal_id: row.dealId,
    sender_role: row.senderRole,
    sender_name: row.senderName,
    body: row.body,
    created_at: row.createdAt.toISOString(),
  };
}

async function systemMessage(db: Db, dealId: number, body: string) {
  await db.insert(schema.messages).values({
    dealId,
    senderRole: "system",
    senderName: "Escrow System",
    body,
  });
}

async function getDealOrThrow(db: Db, dealId: number): Promise<DealRow> {
  const rows = await db
    .select()
    .from(schema.deals)
    .where(eq(schema.deals.id, dealId))
    .limit(1);
  const deal = rows[0];
  if (!deal) throw new Error("Deal not found.");
  return deal;
}

async function getListingOrThrow(
  db: Db,
  listingId: number,
): Promise<ListingRow> {
  const rows = await db
    .select()
    .from(schema.listings)
    .where(eq(schema.listings.id, listingId))
    .limit(1);
  const listing = rows[0];
  if (!listing) throw new Error("Listing not found.");
  return listing;
}

async function createDeal(
  db: Db,
  listing: ListingRow,
  buyerName: string,
  price: number,
  buyerUserId: number | null = null,
): Promise<number> {
  // Pre-market: `price` is the agreed price PER TOKEN, so the deal total is
  // per-token price × token amount. Other categories: price is the total.
  const isPre = listing.category === "premarket";
  const total = isPre
    ? Math.round(price * listing.amount * 1e8) / 1e8
    : price;
  const inserted = await db
    .insert(schema.deals)
    .values({
      listingId: listing.id,
      buyerName,
      sellerName: listing.sellerName,
      buyerUserId,
      sellerUserId: listing.sellerUserId,
      price: total,
      currency: listing.currency,
      status: "awaiting_payment",
      collateralAmount: isPre ? listing.collateralAmount : 0,
      collateralCurrency: isPre ? listing.collateralCurrency : "",
      tgeDate: isPre ? listing.estTge : "",
    })
    .returning({ id: schema.deals.id });
  const deal = inserted[0];
  if (!deal) throw new Error("Failed to create the deal.");
  await db
    .update(schema.listings)
    .set({ status: "in_deal" })
    .where(eq(schema.listings.id, listing.id));
  if (isPre) {
    await systemMessage(
      db,
      deal.id,
      `Pre-market deal created for "${listing.title}": ${listing.amount} ${listing.tokenSymbol || listing.unit} at ${price} ${listing.currency} per token = ${total} ${listing.currency} total. Settlement chain: ${listing.chain || "—"}. Estimated TGE: ${listing.estTge || "not stated by the seller"}. Flow: (1) the buyer pays the total (price + platform fee, calculated by the server from the deal and the admin fee setting) to the escrow wallet via the checkout in this room — the payment then sits at PENDING VERIFICATION until the admin checks the recipient, asset, amount, chain and confirmations on-chain; only a verified payment counts as escrow funded; (2) the seller locks collateral of ${listing.collateralAmount} ${listing.collateralCurrency} into the same escrow wallet and records the tx hash here — the collateral also waits for admin verification before it counts as locked; (3) once both are verified, the deal waits at AWAITING TGE; (4) after TGE the settlement window opens — opening it requires the token contract address, TGE evidence, the buyer's receiving wallet and a delivery deadline — and the seller delivers the token; (5) the admin verifies the settlement — if the token was delivered, the multisig owner releases the payment AND the collateral to the seller; if the seller fails to deliver, the buyer is refunded and compensated from the seller's collateral. All transfers are executed manually by the multisig owner from the escrow wallet — this is not a smart-contract escrow.`,
    );
  } else {
    await systemMessage(
      db,
      deal.id,
      `Deal created for "${listing.title}" at ${price} ${listing.currency}. The buyer pays via the checkout in this deal room's escrow panel: choose ETH (Ethereum) or SOL (Solana), connect the wallet for that chain, then pay the total (price + platform fee, calculated by the server from the deal and the admin fee setting) to the escrow address. Once the tx is sent, the payment sits at PENDING VERIFICATION: the admin checks the recipient, asset, amount, chain and confirmations on-chain, and only a verified payment becomes ESCROW FUNDED. Funds are then held in the multisig escrow wallet until the buyer receives the asset and the multisig owner approves the release.`,
    );
  }
  return deal.id;
}

/* ---------- escrow hardening helpers ---------- */

async function getSettingsMap(db: Db): Promise<Map<string, string>> {
  const rows = await db.select().from(schema.settings);
  return new Map(rows.map((s) => [s.key, s.value]));
}

// The platform fee percent is an admin setting. It is read from the
// settings table at payment time — never taken from the client — and the
// fee amount and total are computed here on the server.
function adminFeePercent(settingMap: Map<string, string>): number {
  const raw = Number(settingMap.get("fee_percent") ?? "");
  return Number.isFinite(raw) && raw > 0 ? raw : 0;
}

function escrowAddressFor(
  settingMap: Map<string, string>,
  chain: "ethereum" | "solana" | "sepolia" | "",
): string {
  if (chain === "ethereum") return settingMap.get("escrow_eth_address") ?? "";
  if (chain === "solana") return settingMap.get("escrow_sol_address") ?? "";
  if (chain === "sepolia")
    return settingMap.get("escrow_sepolia_address") ?? "";
  return "";
}

function round8(n: number): number {
  return Math.round(n * 1e8) / 1e8;
}

// Resolves the optional session token on party actions. An empty token
// means the caller is acting as a guest/wallet identity (legacy nickname
// path). A non-empty token that does not resolve is an expired/forged
// session and is refused outright.
async function resolveActor(db: Db, token: string): Promise<UserRow | null> {
  if (!token) return null;
  const user = await resolveSessionUser(db, token);
  if (!user) {
    throw new Error("Your session has expired. Sign in again to continue.");
  }
  return user;
}

// Binds a buyer/seller action to the authenticated account, not just a
// nickname. Rules:
// - With a session, the actor IS the account: the account's display name
//   must be the deal party, and when the deal side is bound to an account
//   id it must be this account.
// - Without a session, an account-bound side can never be acted on by
//   nickname alone; unbound (guest/wallet) sides keep the nickname check.
function assertParty(opts: {
  boundUserId: number | null;
  partyName: string;
  roleLabel: string;
  actorName: string;
  actorUser: UserRow | null;
}): void {
  const { boundUserId, partyName, roleLabel, actorName, actorUser } = opts;
  if (actorUser) {
    if (actorUser.displayName !== partyName) {
      throw new Error(
        `This account is not the ${roleLabel} of this deal. Sign in with the ${roleLabel}'s account.`,
      );
    }
    if (boundUserId !== null && boundUserId !== actorUser.id) {
      throw new Error(
        `This deal's ${roleLabel} is a different account. Sign in with that account to act.`,
      );
    }
    return;
  }
  if (boundUserId !== null) {
    throw new Error(
      `This deal's ${roleLabel} is bound to a signed-in account. Sign in with that account — a nickname alone is not enough.`,
    );
  }
  if (actorName !== partyName) {
    throw new Error(`Only the ${roleLabel} of this deal can do that.`);
  }
}

// A tx hash can fund exactly one thing in the whole marketplace: it may
// not already be recorded as another deal's payment or collateral, nor
// sit on any deal's admin-rejected burn list.
async function assertTxUnused(
  db: Db,
  tx: string,
  excludeDealId: number,
): Promise<void> {
  const needle = tx.trim().toLowerCase();
  if (!needle) throw new Error("Missing tx hash.");
  const rows = await db.select().from(schema.deals);
  for (const d of rows) {
    if (d.id === excludeDealId) continue;
    if (
      d.paymentTx.trim().toLowerCase() === needle ||
      d.collateralTx.trim().toLowerCase() === needle
    ) {
      throw new Error(
        "This tx hash is already recorded on another deal. A transaction can only fund one deal — check the hash and try again.",
      );
    }
    if (parseBurnedTxs(d.rejectedTxs).includes(needle)) {
      throw new Error(
        "This tx hash was rejected by the admin on another deal and cannot be reused.",
      );
    }
  }
}

function parseBurnedTxs(raw: string): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((x): x is string => typeof x === "string");
    }
  } catch {
    // A corrupt burn list fails closed elsewhere; treat as empty here.
  }
  return [];
}

const okResponse = z.object({ ok: z.literal(true) });

/* ---------- auth helpers (email accounts + sessions) ---------- */

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

// PBKDF2-SHA256 password digest. Raw passwords are never stored or logged.
async function hashPassword(password: string, saltHex: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const saltBytes = hexToBytes(saltHex);
  const salt = saltBytes.buffer.slice(
    saltBytes.byteOffset,
    saltBytes.byteOffset + saltBytes.byteLength,
  ) as ArrayBuffer;
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt,
      iterations: 120_000,
      hash: "SHA-256",
    },
    key,
    256,
  );
  return bytesToHex(new Uint8Array(bits));
}

function randomHex(byteCount: number): string {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(byteCount)));
}

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

async function createSession(db: Db, userId: number): Promise<string> {
  const token = randomHex(32);
  const now = new Date();
  await db.insert(schema.authSessions).values({
    token,
    userId,
    createdAt: now,
    expiresAt: new Date(now.getTime() + SESSION_TTL_MS),
  });
  return token;
}

const authUserShape = z.object({
  email: z.string(),
  display_name: z.string(),
  is_admin: z.boolean(),
});

const authResponse = z.object({
  token: z.string(),
  user: authUserShape,
});

type UserRow = typeof schema.users.$inferSelect;

function toAuthUser(u: UserRow): z.infer<typeof authUserShape> {
  return {
    email: u.email,
    display_name: u.displayName,
    is_admin: u.role === "admin",
  };
}

// Resolves a session token to its user row, or null when the token is
// missing, unknown, or expired. Email accounts only — wallet and guest
// entry never create a session, so they can never pass an admin check.
async function resolveSessionUser(
  db: Db,
  token: string,
): Promise<UserRow | null> {
  if (!token) return null;
  const rows = await db
    .select()
    .from(schema.authSessions)
    .where(eq(schema.authSessions.token, token))
    .limit(1);
  const session = rows[0];
  if (!session || session.expiresAt.getTime() <= Date.now()) return null;
  const userRows = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.id, session.userId))
    .limit(1);
  return userRows[0] ?? null;
}

// Server-side admin gate for every sensitive action (escrow settings, fee,
// multisig release/refund, role changes, admin data). The client hiding a
// button is never the security boundary — this check is.
async function requireAdmin(db: Db, token: string): Promise<UserRow> {
  const user = await resolveSessionUser(db, token);
  if (!user) {
    throw new Error(
      "Admin sign-in required. Sign in with the admin email account first.",
    );
  }
  if (user.role !== "admin") {
    throw new Error(
      "Admin access required. This account does not have the admin role.",
    );
  }
  return user;
}

async function adminExists(db: Db): Promise<boolean> {
  const rows = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.role, "admin"))
    .limit(1);
  return rows.length > 0;
}

export const Actions = {
  getState: defineAction({
    description:
      "Loads the full Polaris OTC state: listings, offers, deals, and the multisig escrow wallet addresses.",
    request: z.object({}),
    response: z.object({
      listings: z.array(listingShape),
      offers: z.array(offerShape),
      deals: z.array(dealShape),
      escrow_address: z.string(),
      escrow_eth_address: z.string(),
      escrow_sol_address: z.string(),
      escrow_sepolia_address: z.string(),
      fee_percent: z.number(),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const [listingRows, offerRows, dealRows, settingRows] =
        await Promise.all([
          db
            .select()
            .from(schema.listings)
            .orderBy(desc(schema.listings.id)),
          db.select().from(schema.offers).orderBy(desc(schema.offers.id)),
          db.select().from(schema.deals).orderBy(desc(schema.deals.id)),
          db.select().from(schema.settings),
        ]);
      const titleById = new Map(listingRows.map((l) => [l.id, l.title]));
      const categoryById = new Map(
        listingRows.map((l) => [l.id, l.category]),
      );
      const settingMap = new Map(settingRows.map((s) => [s.key, s.value]));
      const feeRaw = Number(settingMap.get("fee_percent") ?? "");
      return {
        listings: listingRows.map(toListing),
        offers: offerRows.map(toOffer),
        deals: dealRows.map((d) =>
          toDeal(
            d,
            titleById.get(d.listingId) ?? "Listing",
            categoryById.get(d.listingId) ?? "points",
          ),
        ),
        escrow_address: settingMap.get("escrow_address") ?? "",
        escrow_eth_address: settingMap.get("escrow_eth_address") ?? "",
        escrow_sol_address: settingMap.get("escrow_sol_address") ?? "",
        escrow_sepolia_address:
          settingMap.get("escrow_sepolia_address") ?? "",
        fee_percent: Number.isFinite(feeRaw) && feeRaw > 0 ? feeRaw : 0,
      };
    },
  }),

  createListing: defineAction({
    description:
      "Creates a new OTC listing (airdrop points, whitelist, NFT, or a pre-market token allocation sold before its TGE) under the seller's name. Pre-market listings also carry the token symbol, the estimated TGE, and the seller collateral terms; for them the price is per token.",
    request: z.object({
      token: z.string().trim().max(200).default(""),
      title: z.string().trim().min(1).max(120),
      category: categoryEnum,
      project: z.string().trim().min(1).max(80),
      amount: z.number().positive().max(1_000_000_000_000),
      unit: z.string().trim().min(1).max(30),
      price: z.number().positive().max(1_000_000_000),
      currency: currencyEnum,
      chain: z.string().trim().max(40),
      seller_name: z.string().trim().min(1).max(40),
      description: z.string().trim().max(600),
      token_symbol: z.string().trim().max(20).default(""),
      est_tge: z.string().trim().max(40).default(""),
      collateral_amount: z.number().min(0).max(1_000_000_000).default(0),
      // Collateral is restricted to the assets the escrow wallets can
      // actually hold and the admin can verify: ETH, SOL, USDT, USDC.
      collateral_currency: z
        .enum(["USDT", "USDC", "SOL", "ETH", ""])
        .default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      // With a session, the seller identity is the account itself — the
      // client-supplied nickname is ignored.
      const actorUser = await resolveActor(db, args.token);
      const sellerName = actorUser ? actorUser.displayName : args.seller_name;
      const isPre = args.category === "premarket";
      if (isPre) {
        if (!args.token_symbol) {
          throw new Error("A pre-market listing needs the token symbol.");
        }
        if (!args.est_tge) {
          throw new Error(
            "A pre-market listing needs the estimated TGE (a date or a period such as Q1 2027).",
          );
        }
        if (!args.chain) {
          throw new Error(
            "A pre-market listing needs the settlement chain where the token will be delivered.",
          );
        }
        if (!(args.collateral_amount > 0) || !args.collateral_currency) {
          throw new Error(
            "A pre-market listing needs the seller collateral amount and currency — the collateral is what compensates the buyer if the seller fails to deliver after TGE.",
          );
        }
      }
      const inserted = await db
        .insert(schema.listings)
        .values({
          title: args.title,
          category: args.category,
          project: args.project,
          amount: args.amount,
          unit: args.unit,
          price: args.price,
          currency: args.currency,
          chain: args.chain,
          sellerName,
          sellerUserId: actorUser ? actorUser.id : null,
          description: args.description,
          tokenSymbol: isPre ? args.token_symbol : "",
          estTge: isPre ? args.est_tge : "",
          collateralAmount: isPre ? args.collateral_amount : 0,
          collateralCurrency: isPre ? args.collateral_currency : "",
          status: "active",
        })
        .returning({ id: schema.listings.id });
      const row = inserted[0];
      if (!row) throw new Error("Failed to create the listing.");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  cancelListing: defineAction({
    description:
      "Cancels an active listing owned by the seller. When the listing is bound to a signed-in account, that account's session token is required — a matching nickname alone is refused.",
    request: z.object({
      listing_id: z.number().int().positive(),
      seller_name: z.string().trim().min(1).max(40),
      token: z.string().trim().max(200).default(""),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const listing = await getListingOrThrow(db, args.listing_id);
      const actorUser = await resolveActor(db, args.token);
      assertParty({
        boundUserId: listing.sellerUserId,
        partyName: listing.sellerName,
        roleLabel: "seller",
        actorName: args.seller_name,
        actorUser,
      });
      if (listing.status !== "active") {
        throw new Error("This listing is no longer active.");
      }
      await db
        .update(schema.listings)
        .set({ status: "cancelled" })
        .where(eq(schema.listings.id, listing.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  buyNow: defineAction({
    description:
      "The buyer buys a listing at the ask price; creates a deal and opens the escrow chat room. With a session token the buyer identity is the signed-in account (its display name and user id are bound to the deal); without one, the guest nickname is used and the deal stays unbound.",
    request: z.object({
      listing_id: z.number().int().positive(),
      buyer_name: z.string().trim().min(1).max(40),
      token: z.string().trim().max(200).default(""),
    }),
    response: z.object({ deal_id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const listing = await getListingOrThrow(db, args.listing_id);
      if (listing.status !== "active") {
        throw new Error("This listing is no longer available.");
      }
      const actorUser = await resolveActor(db, args.token);
      const buyerName = actorUser ? actorUser.displayName : args.buyer_name;
      if (
        listing.sellerName === buyerName ||
        (actorUser !== null &&
          listing.sellerUserId !== null &&
          listing.sellerUserId === actorUser.id)
      ) {
        throw new Error("You cannot buy your own listing. Change your nickname to act as a different buyer.");
      }
      const dealId = await createDeal(
        db,
        listing,
        buyerName,
        listing.price,
        actorUser ? actorUser.id : null,
      );
      ctx.invalidateQueries();
      return { deal_id: dealId };
    },
  }),

  makeOffer: defineAction({
    description:
      "The buyer sends a price offer on a listing. With a session token the buyer identity is the signed-in account and the offer is bound to it.",
    request: z.object({
      listing_id: z.number().int().positive(),
      buyer_name: z.string().trim().min(1).max(40),
      price: z.number().positive().max(1_000_000_000),
      message: z.string().trim().max(300),
      token: z.string().trim().max(200).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const listing = await getListingOrThrow(db, args.listing_id);
      if (listing.status !== "active") {
        throw new Error("This listing is no longer available.");
      }
      const actorUser = await resolveActor(db, args.token);
      const buyerName = actorUser ? actorUser.displayName : args.buyer_name;
      if (
        listing.sellerName === buyerName ||
        (actorUser !== null &&
          listing.sellerUserId !== null &&
          listing.sellerUserId === actorUser.id)
      ) {
        throw new Error("You cannot send an offer on your own listing.");
      }
      const inserted = await db
        .insert(schema.offers)
        .values({
          listingId: listing.id,
          buyerName,
          buyerUserId: actorUser ? actorUser.id : null,
          price: args.price,
          message: args.message,
          status: "pending",
        })
        .returning({ id: schema.offers.id });
      const row = inserted[0];
      if (!row) throw new Error("Failed to send the offer.");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  respondOffer: defineAction({
    description:
      "The seller accepts or rejects an offer. An accepted offer becomes a deal and opens the escrow chat room. When the listing is bound to a signed-in account, that account's session token is required.",
    request: z.object({
      offer_id: z.number().int().positive(),
      seller_name: z.string().trim().min(1).max(40),
      accept: z.boolean(),
      token: z.string().trim().max(200).default(""),
    }),
    response: z.object({ deal_id: z.number().nullable() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const offerRows = await db
        .select()
        .from(schema.offers)
        .where(eq(schema.offers.id, args.offer_id))
        .limit(1);
      const offer = offerRows[0];
      if (!offer) throw new Error("Offer not found.");
      if (offer.status !== "pending") {
        throw new Error("This offer has already been answered.");
      }
      const listing = await getListingOrThrow(db, offer.listingId);
      const actorUser = await resolveActor(db, args.token);
      assertParty({
        boundUserId: listing.sellerUserId,
        partyName: listing.sellerName,
        roleLabel: "seller",
        actorName: args.seller_name,
        actorUser,
      });
      if (!args.accept) {
        await db
          .update(schema.offers)
          .set({ status: "rejected" })
          .where(eq(schema.offers.id, offer.id));
        ctx.invalidateQueries();
        return { deal_id: null };
      }
      if (listing.status !== "active") {
        throw new Error("This listing is no longer available.");
      }
      await db
        .update(schema.offers)
        .set({ status: "accepted" })
        .where(eq(schema.offers.id, offer.id));
      // Offer pending lain untuk listing yang sama otomatis kedaluwarsa.
      const others = await db
        .select()
        .from(schema.offers)
        .where(eq(schema.offers.listingId, listing.id));
      for (const other of others) {
        if (other.id !== offer.id && other.status === "pending") {
          await db
            .update(schema.offers)
            .set({ status: "rejected" })
            .where(eq(schema.offers.id, other.id));
        }
      }
      const dealId = await createDeal(
        db,
        listing,
        offer.buyerName,
        offer.price,
        offer.buyerUserId,
      );
      ctx.invalidateQueries();
      return { deal_id: dealId };
    },
  }),

  getDealRoom: defineAction({
    description:
      "Loads one deal with its listing and all chat messages in the deal room.",
    request: z.object({ deal_id: z.number().int().positive() }),
    response: z.object({
      deal: dealShape,
      listing: listingShape,
      messages: z.array(messageShape),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const deal = await getDealOrThrow(db, args.deal_id);
      const listing = await getListingOrThrow(db, deal.listingId);
      const rows = await db
        .select()
        .from(schema.messages)
        .where(eq(schema.messages.dealId, deal.id))
        .orderBy(asc(schema.messages.id));
      return {
        deal: toDeal(deal, listing.title, listing.category),
        listing: toListing(listing),
        messages: rows.map(toMessage),
      };
    },
  }),

  sendMessage: defineAction({
    description:
      "Sends a chat message in the deal room as that deal's buyer or seller. When a side of the deal is bound to a signed-in account, posting as that side requires that account's session token — a matching nickname alone is refused.",
    request: z.object({
      deal_id: z.number().int().positive(),
      sender_name: z.string().trim().min(1).max(40),
      body: z.string().trim().min(1).max(1000),
      token: z.string().trim().max(200).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const deal = await getDealOrThrow(db, args.deal_id);
      const actorUser = await resolveActor(db, args.token);
      const effectiveName = actorUser
        ? actorUser.displayName
        : args.sender_name;
      let role: "buyer" | "seller";
      if (effectiveName === deal.buyerName) role = "buyer";
      else if (effectiveName === deal.sellerName) role = "seller";
      else {
        throw new Error(
          "Your nickname is neither the buyer nor the seller of this deal. Match your nickname to one of the parties to join the chat.",
        );
      }
      assertParty({
        boundUserId: role === "buyer" ? deal.buyerUserId : deal.sellerUserId,
        partyName: role === "buyer" ? deal.buyerName : deal.sellerName,
        roleLabel: role,
        actorName: args.sender_name,
        actorUser,
      });
      if (
        deal.status === "released" ||
        deal.status === "refunded" ||
        deal.status === "cancelled" ||
        deal.status === "compensated"
      ) {
        throw new Error("This deal is closed; the chat can no longer continue.");
      }
      const inserted = await db
        .insert(schema.messages)
        .values({
          dealId: deal.id,
          senderRole: role,
          senderName: effectiveName,
          body: args.body,
        })
        .returning({ id: schema.messages.id });
      const row = inserted[0];
      if (!row) throw new Error("Failed to send the message.");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  dealAction: defineAction({
    description:
      "Runs one escrow flow step on a deal: pay, deliver asset, confirm receipt, dispute, or cancel. A manual mark_paid only RECORDS the payment — the deal moves to payment_review and counts as funded only after the admin verifies it (verifyEscrow). Pre-market deals also support open_settlement, which opens the post-TGE settlement window once the deal is awaiting TGE and requires the token contract, TGE evidence, the buyer's receiving wallet, and a delivery deadline. When a side of the deal is bound to a signed-in account, that account's session token is required.",
    request: z.object({
      deal_id: z.number().int().positive(),
      actor_name: z.string().trim().min(1).max(40),
      token: z.string().trim().max(200).default(""),
      action: z.enum([
        "mark_paid",
        "mark_delivered",
        "confirm_received",
        "open_dispute",
        "cancel",
        "open_settlement",
      ]),
      payment_tx: z.string().trim().max(120).default(""),
      delivery_proof: z.string().trim().max(500).default(""),
      dispute_reason: z.string().trim().max(500).default(""),
      token_contract: z.string().trim().max(120).default(""),
      tge_evidence: z.string().trim().max(500).default(""),
      buyer_receive_wallet: z.string().trim().max(120).default(""),
      delivery_deadline: z.string().trim().max(40).default(""),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const deal = await getDealOrThrow(db, args.deal_id);
      const actorUser = await resolveActor(db, args.token);
      const effectiveName = actorUser
        ? actorUser.displayName
        : args.actor_name;
      const isBuyer = effectiveName === deal.buyerName;
      const isSeller = effectiveName === deal.sellerName;
      if (!isBuyer && !isSeller) {
        throw new Error("You are not a party to this deal.");
      }
      if (isBuyer) {
        assertParty({
          boundUserId: deal.buyerUserId,
          partyName: deal.buyerName,
          roleLabel: "buyer",
          actorName: args.actor_name,
          actorUser,
        });
      }
      if (isSeller) {
        assertParty({
          boundUserId: deal.sellerUserId,
          partyName: deal.sellerName,
          roleLabel: "seller",
          actorName: args.actor_name,
          actorUser,
        });
      }
      const now = new Date();

      const dealListing = await getListingOrThrow(db, deal.listingId);
      const isPre = dealListing.category === "premarket";

      if (args.action === "mark_paid") {
        if (!isBuyer) throw new Error("Only the buyer can mark the payment.");
        if (deal.status !== "awaiting_payment") {
          throw new Error("The deal is not awaiting payment.");
        }
        if (args.payment_tx.length < 4) {
          throw new Error("Paste the payment tx hash first as evidence.");
        }
        // Recording is not funding: the payment enters PENDING
        // VERIFICATION and only counts as escrow funded after the admin
        // verifies recipient, asset, amount, chain and confirmations.
        await assertTxUnused(db, args.payment_tx, deal.id);
        if (
          parseBurnedTxs(deal.rejectedTxs).includes(
            args.payment_tx.trim().toLowerCase(),
          )
        ) {
          throw new Error(
            "This tx hash was already rejected by the admin for this deal and cannot be recorded again.",
          );
        }
        await db
          .update(schema.deals)
          .set({
            status: "payment_review",
            paymentTx: args.payment_tx,
            paymentState: "pending",
            paymentConfirmations: 0,
            paymentVerifiedBy: "",
            paymentAdminNote: "",
            updatedAt: now,
          })
          .where(eq(schema.deals.id, deal.id));
        if (isPre) {
          await systemMessage(
            db,
            deal.id,
            `The buyer recorded a manual payment. Tx: ${args.payment_tx}. Status: PENDING ADMIN VERIFICATION — the admin checks the recipient (escrow wallet), asset, amount, chain and confirmations on-chain before the payment counts as escrow funded. Once verified, the seller locks the collateral of ${deal.collateralAmount} ${deal.collateralCurrency} into the same escrow wallet and records its tx hash in this room (also pending verification); then the deal waits at AWAITING TGE (estimated TGE: ${deal.tgeDate || "not stated"}).`,
          );
        } else {
          await systemMessage(
            db,
            deal.id,
            `The buyer recorded a manual payment. Tx: ${args.payment_tx}. Status: PENDING ADMIN VERIFICATION — the admin checks the recipient (escrow wallet), asset, amount, chain and confirmations on-chain before the payment counts as escrow funded. Once verified, the seller delivers the asset; funds stay locked until the buyer confirms receipt and the multisig approves the release.`,
          );
        }
      } else if (args.action === "open_settlement") {
        if (!isPre) {
          throw new Error("Only pre-market deals have a settlement window.");
        }
        if (deal.status !== "awaiting_tge") {
          throw new Error(
            "The settlement window can only open while the deal is awaiting TGE (buyer payment and seller collateral both verified in escrow).",
          );
        }
        // Settlement may only open with the full settlement record: the
        // token contract (proof of which token the TGE produced), TGE
        // evidence, the wallet the buyer receives the token at, and a
        // delivery deadline the seller is held to.
        if (args.token_contract.length < 8) {
          throw new Error(
            "Enter the token contract address — settlement cannot open without proof of which token the TGE produced.",
          );
        }
        if (args.tge_evidence.length < 4) {
          throw new Error(
            "Enter the TGE evidence (the official announcement or explorer link showing the token launched).",
          );
        }
        if (args.buyer_receive_wallet.length < 8) {
          throw new Error(
            "Enter the buyer's receiving wallet — the address the seller must deliver the token to.",
          );
        }
        if (
          !/^\d{4}-\d{2}-\d{2}/.test(args.delivery_deadline) ||
          Number.isNaN(Date.parse(args.delivery_deadline))
        ) {
          throw new Error(
            "Enter the delivery deadline as a date (YYYY-MM-DD) — the seller must deliver by then.",
          );
        }
        await db
          .update(schema.deals)
          .set({
            status: "settlement_window",
            tokenContract: args.token_contract,
            tgeEvidence: args.tge_evidence,
            buyerReceiveWallet: args.buyer_receive_wallet,
            deliveryDeadline: args.delivery_deadline,
            updatedAt: now,
          })
          .where(eq(schema.deals.id, deal.id));
        await systemMessage(
          db,
          deal.id,
          `The settlement window is OPEN — the token's TGE has been reached (estimated TGE was ${deal.tgeDate || "not stated"}). Token contract: ${args.token_contract}. TGE evidence: ${args.tge_evidence}. Seller: deliver the token to the buyer's receiving wallet ${args.buyer_receive_wallet} on the settlement chain (${dealListing.chain || "—"}) by the delivery deadline ${args.delivery_deadline}, then paste the delivery tx hash here. The admin verifies the settlement; if the token arrives, the multisig owner releases the payment AND the collateral back to the seller. If the seller fails to deliver by the deadline, the admin can close the deal as compensated: the buyer is refunded and paid the seller's collateral as compensation.`,
        );
      } else if (args.action === "mark_delivered") {
        if (!isSeller) throw new Error("Only the seller can mark delivery.");
        if (isPre) {
          if (deal.status !== "settlement_window") {
            throw new Error(
              "For a pre-market deal the token can only be delivered inside the settlement window, after TGE.",
            );
          }
        } else if (deal.status !== "paid_escrow") {
          throw new Error("The buyer's payment has not been verified in escrow yet.");
        }
        if (args.delivery_proof.length < 3) {
          throw new Error("Enter the delivery proof first (tx hash / transfer note).");
        }
        await db
          .update(schema.deals)
          .set({
            status: "delivered",
            deliveryProof: args.delivery_proof,
            updatedAt: now,
          })
          .where(eq(schema.deals.id, deal.id));
        await systemMessage(
          db,
          deal.id,
          `The seller marked the asset as delivered. Proof: ${args.delivery_proof}. Buyer, check the asset, then tap "Confirm Received" if everything matches.`,
        );
      } else if (args.action === "confirm_received") {
        if (!isBuyer) throw new Error("Only the buyer can confirm receipt.");
        if (deal.status !== "delivered") {
          throw new Error("The seller has not marked the asset as delivered yet.");
        }
        await db
          .update(schema.deals)
          .set({ status: "confirmed", updatedAt: now })
          .where(eq(schema.deals.id, deal.id));
        await systemMessage(
          db,
          deal.id,
          "The buyer confirmed the asset was received. The deal now awaits the release approval from the multisig owner in the Multisig Panel.",
        );
      } else if (args.action === "open_dispute") {
        if (
          deal.status !== "payment_review" &&
          deal.status !== "paid_escrow" &&
          deal.status !== "collateral_review" &&
          deal.status !== "delivered" &&
          deal.status !== "confirmed" &&
          deal.status !== "awaiting_tge" &&
          deal.status !== "settlement_window"
        ) {
          throw new Error("A dispute can only be opened after the payment has entered escrow.");
        }
        if (args.dispute_reason.length < 5) {
          throw new Error("Write the dispute reason first.");
        }
        await db
          .update(schema.deals)
          .set({
            status: "disputed",
            disputeReason: args.dispute_reason,
            updatedAt: now,
          })
          .where(eq(schema.deals.id, deal.id));
        await systemMessage(
          db,
          deal.id,
          `${effectiveName} opened a dispute: ${args.dispute_reason}. Funds stay locked in escrow. The AI Admin can be asked to verify the evidence, and the final decision (release / refund) rests with the multisig owner.`,
        );
      } else {
        // cancel
        if (deal.status !== "awaiting_payment") {
          throw new Error("A deal can only be cancelled before the payment enters escrow.");
        }
        await db
          .update(schema.deals)
          .set({ status: "cancelled", updatedAt: now })
          .where(eq(schema.deals.id, deal.id));
        await db
          .update(schema.listings)
          .set({ status: "active" })
          .where(eq(schema.listings.id, deal.listingId));
        await systemMessage(
          db,
          deal.id,
          `The deal was cancelled by ${effectiveName}. The listing is active again in the marketplace.`,
        );
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  multisigDecide: defineAction({
    description:
      "Multisig owner decision: release the escrow funds to the seller, refund them to the buyer, or (pre-market only, when the seller failed to deliver at settlement) compensate the buyer — refund the payment and pay the seller's collateral to the buyer. Admin only — the session token must belong to a user with the admin role. All transfers are executed manually by the multisig owner from the escrow wallet; this action only records the decision.",
    request: z.object({
      token: z.string().trim().max(200),
      deal_id: z.number().int().positive(),
      decision: z.enum(["release", "refund", "compensate"]),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await requireAdmin(db, args.token);
      const deal = await getDealOrThrow(db, args.deal_id);
      const dealListing = await getListingOrThrow(db, deal.listingId);
      const isPre = dealListing.category === "premarket";
      const now = new Date();
      if (args.decision === "release") {
        if (deal.status !== "confirmed" && deal.status !== "disputed") {
          throw new Error(
            "Release is only possible after the buyer confirms receipt, or from a dispute.",
          );
        }
        if (isPre && deal.status === "confirmed" && !deal.tokenContract) {
          throw new Error(
            "This pre-market deal has no settlement record (token contract, TGE evidence, buyer receiving wallet, delivery deadline). The settlement window must be opened with those details before a release can be recorded.",
          );
        }
        await db
          .update(schema.deals)
          .set({ status: "released", updatedAt: now })
          .where(eq(schema.deals.id, deal.id));
        await db
          .update(schema.listings)
          .set({ status: "sold" })
          .where(eq(schema.listings.id, deal.listingId));
        if (isPre) {
          await systemMessage(
            db,
            deal.id,
            `Settlement verified. The multisig owner approved the RELEASE of the payment ${deal.price} ${deal.currency} AND the seller collateral ${deal.collateralAmount} ${deal.collateralCurrency} to the seller (${deal.sellerName}). Both transfers are sent manually from the multisig escrow wallet. Pre-market deal completed.`,
          );
        } else {
          await systemMessage(
            db,
            deal.id,
            `The multisig owner approved the RELEASE of ${deal.price} ${deal.currency} to the seller (${deal.sellerName}). Deal completed.`,
          );
        }
      } else if (args.decision === "compensate") {
        if (!isPre) {
          throw new Error(
            "Compensation from collateral only applies to pre-market deals.",
          );
        }
        if (
          deal.status !== "settlement_window" &&
          deal.status !== "delivered" &&
          deal.status !== "disputed"
        ) {
          throw new Error(
            "Compensation is only possible during the settlement window, after a failed delivery, or from a dispute.",
          );
        }
        await db
          .update(schema.deals)
          .set({ status: "compensated", updatedAt: now })
          .where(eq(schema.deals.id, deal.id));
        await db
          .update(schema.listings)
          .set({ status: "cancelled" })
          .where(eq(schema.listings.id, deal.listingId));
        await systemMessage(
          db,
          deal.id,
          `The seller failed to deliver the token at settlement. The multisig owner decided COMPENSATION: the buyer's payment of ${deal.price} ${deal.currency} is refunded to the buyer (${deal.buyerName}) and the seller's collateral of ${deal.collateralAmount} ${deal.collateralCurrency} is paid to the buyer as compensation. Both transfers are sent manually from the multisig escrow wallet. The deal is closed and the listing is cancelled.`,
        );
      } else {
        if (
          deal.status !== "disputed" &&
          deal.status !== "paid_escrow" &&
          deal.status !== "delivered" &&
          !(isPre && deal.status === "awaiting_tge") &&
          !(isPre && deal.status === "settlement_window")
        ) {
          throw new Error(
            "A refund is only possible from a dispute, or before the buyer confirms receipt.",
          );
        }
        await db
          .update(schema.deals)
          .set({ status: "refunded", updatedAt: now })
          .where(eq(schema.deals.id, deal.id));
        await db
          .update(schema.listings)
          .set({ status: "active" })
          .where(eq(schema.listings.id, deal.listingId));
        if (isPre) {
          await systemMessage(
            db,
            deal.id,
            `The multisig owner decided to REFUND ${deal.price} ${deal.currency} to the buyer (${deal.buyerName}) and return the seller collateral of ${deal.collateralAmount} ${deal.collateralCurrency} to the seller (${deal.sellerName}). Both transfers are sent manually from the multisig escrow wallet. The deal is closed and the listing is active again.`,
          );
        } else {
          await systemMessage(
            db,
            deal.id,
            `The multisig owner decided to REFUND ${deal.price} ${deal.currency} to the buyer (${deal.buyerName}). The deal is closed and the listing is active again.`,
          );
        }
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  aiAdminReview: defineAction({
    description:
      "The AI Admin verifies the deal status, payment/delivery evidence, and chat history, then posts its assessment + recommendation to the deal room.",
    request: z.object({ deal_id: z.number().int().positive() }),
    response: z.object({ message_id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const deal = await getDealOrThrow(db, args.deal_id);
      const listing = await getListingOrThrow(db, deal.listingId);
      const rows = await db
        .select()
        .from(schema.messages)
        .where(eq(schema.messages.dealId, deal.id))
        .orderBy(asc(schema.messages.id));
      const chatLog = rows
        .slice(-30)
        .map((m) => `[${m.senderRole}] ${m.senderName}: ${m.body}`)
        .join("\n");

      const reviewSchema = z.object({
        verdict: z.enum(["aman", "perlu_bukti", "berisiko"]),
        summary: z.string().min(1).max(700),
        recommendation: z.string().min(1).max(400),
      });
      const review = await ctx.inference.complete(
        [
          "You are the AI Admin in a crypto OTC app. Your job: verify one escrow deal and give a recommendation. You do NOT hold funds and CANNOT release funds — release/refund decisions always rest with the human multisig owner.",
          "",
          `Listing: ${listing.title} (${listing.category}) — project ${listing.project}, amount ${listing.amount} ${listing.unit}, chain ${listing.chain || "-"}.`,
          `Deal price: ${deal.price} ${deal.currency}.`,
          `Buyer: ${deal.buyerName}. Seller: ${deal.sellerName}.`,
          `Current deal status: ${deal.status}.`,
          `Payment evidence (tx hash from the buyer): ${deal.paymentTx || "(none yet)"}.`,
          `Payment admin verification: ${deal.paymentTx ? (deal.paymentState === "pending" ? "PENDING — recorded but NOT yet verified by the admin; the deal is not funded" : deal.paymentState === "rejected" ? "REJECTED by the admin" : `verified by ${deal.paymentVerifiedBy || "admin"} with ${deal.paymentConfirmations} confirmation(s)`) : "(no payment recorded)"}. A recorded-but-unverified payment must never be treated as funds in escrow.`,
          `Delivery proof (from the seller): ${deal.deliveryProof || "(none yet)"}.`,
          `Dispute reason: ${deal.disputeReason || "(no dispute)"}.`,
          `Pre-market terms (only relevant when the category is premarket): token ${listing.tokenSymbol || "-"}, estimated TGE ${listing.estTge || "-"}, settlement chain ${listing.chain || "-"}, seller collateral ${deal.collateralAmount} ${deal.collateralCurrency}, collateral tx recorded: ${deal.collateralTx || "(not yet)"}, collateral admin verification: ${deal.collateralTx ? (deal.collateralState === "pending" ? "PENDING — not yet verified, not locked" : deal.collateralState === "rejected" ? "REJECTED by the admin" : `verified by ${deal.collateralVerifiedBy || "admin"} with ${deal.collateralConfirmations} confirmation(s)`) : "(not recorded)"}. Settlement record: token contract ${deal.tokenContract || "(not set)"}, TGE evidence ${deal.tgeEvidence || "(not set)"}, buyer receiving wallet ${deal.buyerReceiveWallet || "(not set)"}, delivery deadline ${deal.deliveryDeadline || "(not set)"}. The correct pre-market sequence is: buyer payment recorded → admin verifies payment → escrow funded → seller collateral recorded → admin verifies collateral → status awaiting_tge → settlement window opens after TGE with the token contract, TGE evidence, buyer receiving wallet and delivery deadline recorded → seller delivers the token → buyer confirms → multisig releases payment + collateral to the seller; if the seller fails to deliver, the multisig compensates the buyer (refund + collateral).`,
          "",
          "Recent chat & system log:",
          chatLog || "(empty)",
          "",
          "Judge the completeness of the evidence against the deal status. verdict: 'aman' when the evidence is consistent with the status and the deal can proceed to the next step; 'perlu_bukti' when evidence is incomplete; 'berisiko' when there are inconsistencies, conflicting claims, or signs of fraud. summary: a verification summary in English, naming the evidence that exists and what is missing. recommendation: the concrete next step for the buyer/seller/multisig.",
        ].join("\n"),
        { schema: reviewSchema },
      );

      const verdictLabel =
        review.verdict === "aman"
          ? "SAFE"
          : review.verdict === "perlu_bukti"
            ? "NEEDS MORE EVIDENCE"
            : "HIGH RISK";
      const body = `AI Admin verification result — ${verdictLabel}.\n${review.summary}\nRecommendation: ${review.recommendation}\nThe release/refund decision remains with the multisig owner.`;
      const inserted = await db
        .insert(schema.messages)
        .values({
          dealId: deal.id,
          senderRole: "ai",
          senderName: "Admin AI",
          body,
        })
        .returning({ id: schema.messages.id });
      const row = inserted[0];
      if (!row) throw new Error("Failed to post the AI verification result.");
      ctx.invalidateQueries();
      return { message_id: row.id };
    },
  }),

  setEscrowSettings: defineAction({
    description:
      "The admin sets separate escrow addresses for ETH (EVM) and SOL (Solana) payments, a separate escrow address for Sepolia testnet ETH trials, plus the platform fee percentage. Admin only — the session token must belong to a user with the admin role.",
    request: z.object({
      token: z.string().trim().max(200),
      eth_address: z.string().trim().max(120),
      sol_address: z.string().trim().max(120),
      sepolia_address: z.string().trim().max(120),
      fee_percent: z.number().min(0).max(25),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await requireAdmin(db, args.token);
      const upsert = async (key: string, value: string) => {
        await db
          .insert(schema.settings)
          .values({ key, value })
          .onConflictDoUpdate({
            target: schema.settings.key,
            set: { value },
          });
      };
      await upsert("escrow_eth_address", args.eth_address);
      await upsert("escrow_sol_address", args.sol_address);
      await upsert("escrow_sepolia_address", args.sepolia_address);
      await upsert("fee_percent", String(args.fee_percent));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  recordWalletPayment: defineAction({
    description:
      "Records the buyer's wallet payment to the escrow address (ETH on Ethereum mainnet, ETH on the Sepolia testnet, or SOL on Solana). The fee percent is read from the admin settings and the fee amount and total are computed on the server from the deal — the client only supplies the price in the payment asset (validated against the deal price when the listing currency is the payment asset). The payment does NOT fund the deal yet: it enters payment_review as PENDING VERIFICATION and only becomes escrow funded (paid_escrow) after the admin verifies recipient, asset, amount, chain and confirmations via verifyEscrow. A tx hash already used on any deal, or previously rejected by an admin, is refused. Sepolia payments go to the separate Sepolia escrow address and are stored with payment_chain 'sepolia' so testnet trials never mix with mainnet records.",
    request: z.object({
      deal_id: z.number().int().positive(),
      actor_name: z.string().trim().min(1).max(40),
      token: z.string().trim().max(200).default(""),
      chain: z.enum(["ethereum", "solana"]),
      network: z.enum(["mainnet", "sepolia"]).default("mainnet"),
      payment_tx: z.string().trim().min(4).max(160),
      payment_amount: z.number().positive().max(1_000_000_000),
      payer_wallet: z.string().trim().max(120),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const deal = await getDealOrThrow(db, args.deal_id);
      const actorUser = await resolveActor(db, args.token);
      assertParty({
        boundUserId: deal.buyerUserId,
        partyName: deal.buyerName,
        roleLabel: "buyer",
        actorName: args.actor_name,
        actorUser,
      });
      if (deal.status !== "awaiting_payment") {
        throw new Error("This deal is not awaiting payment.");
      }
      const isSepolia = args.network === "sepolia";
      if (isSepolia && args.chain !== "ethereum") {
        throw new Error(
          "Sepolia testnet payments are ETH only — pick the ETH payment asset.",
        );
      }
      const settingMap = await getSettingsMap(db);
      const escrowAddress = escrowAddressFor(
        settingMap,
        isSepolia ? "sepolia" : args.chain,
      );
      if (!escrowAddress) {
        throw new Error(
          isSepolia
            ? "The Sepolia testnet escrow address has not been set by the admin; the testnet payment cannot be recorded."
            : "The escrow address for this chain has not been set by the admin; the payment cannot be recorded.",
        );
      }
      const asset = args.chain === "ethereum" ? "ETH" : "SOL";
      const networkNote = isSepolia
        ? " SEPOLIA TESTNET (chain 11155111) — test funds only, no real value."
        : "";
      // Server-side amounts: the fee percent comes from the admin
      // settings, never from the client; fee and total are computed here.
      // When the listing is priced in the payment asset, the amount must
      // be exactly the deal price — the client cannot understate it.
      if (deal.currency === asset) {
        if (Math.abs(args.payment_amount - deal.price) > 0.000001) {
          throw new Error(
            `The payment amount must equal the deal price of ${deal.price} ${asset} for a listing priced in ${asset}.`,
          );
        }
      }
      const feePercent = adminFeePercent(settingMap);
      const feeAmount = round8((args.payment_amount * feePercent) / 100);
      const totalAmount = round8(args.payment_amount + feeAmount);
      if (
        deal.collateralTx &&
        deal.collateralTx.trim().toLowerCase() ===
          args.payment_tx.trim().toLowerCase()
      ) {
        throw new Error(
          "This tx hash is already recorded as this deal's collateral — a transaction can only fund one thing.",
        );
      }
      await assertTxUnused(db, args.payment_tx, deal.id);
      if (
        parseBurnedTxs(deal.rejectedTxs).includes(
          args.payment_tx.trim().toLowerCase(),
        )
      ) {
        throw new Error(
          "This tx hash was already rejected by the admin for this deal and cannot be recorded again.",
        );
      }
      const now = new Date();
      await db
        .update(schema.deals)
        .set({
          status: "payment_review",
          paymentTx: args.payment_tx,
          paymentChain: isSepolia ? "sepolia" : args.chain,
          paymentAmount: args.payment_amount,
          feePercent,
          feeAmount,
          totalAmount,
          payerWallet: args.payer_wallet,
          paymentState: "pending",
          paymentConfirmations: 0,
          paymentVerifiedBy: "",
          paymentAdminNote: "",
          updatedAt: now,
        })
        .where(eq(schema.deals.id, deal.id));
      const payListing = await getListingOrThrow(db, deal.listingId);
      if (payListing.category === "premarket") {
        await systemMessage(
          db,
          deal.id,
          `Wallet payment recorded — PENDING ADMIN VERIFICATION.${networkNote} The buyer paid a total of ${totalAmount} ${asset} (price ${args.payment_amount} ${asset} + platform fee ${feeAmount} ${asset} / ${feePercent}%, calculated by the server) to the escrow wallet ${escrowAddress}. Tx: ${args.payment_tx}. The payment only counts as escrow funded once the admin verifies the recipient, asset, amount, chain and confirmations on-chain. Next step for this pre-market deal after verification: the seller locks the collateral of ${deal.collateralAmount} ${deal.collateralCurrency} into the same escrow wallet${isSepolia ? " on the Sepolia testnet" : ""} and records its tx hash in this room (also pending verification). Once the collateral is verified, the deal moves to AWAITING TGE (estimated TGE: ${deal.tgeDate || "not stated"}).`,
        );
      } else {
        await systemMessage(
          db,
          deal.id,
          `Wallet payment recorded — PENDING ADMIN VERIFICATION.${networkNote} The buyer paid a total of ${totalAmount} ${asset} (price ${args.payment_amount} ${asset} + platform fee ${feeAmount} ${asset} / ${feePercent}%, calculated by the server) to the escrow wallet ${escrowAddress}. Tx: ${args.payment_tx}. The payment only counts as ESCROW FUNDED once the admin verifies the recipient, asset, amount, chain and confirmations on-chain. Funds are then held in the multisig escrow wallet (not a smart-contract escrow in this app); release to the seller or refund to the buyer is executed manually by the multisig owner outside the app after verification, and the decision is recorded in the app. The seller delivers the asset after the payment is verified.`,
        );
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  recordCollateral: defineAction({
    description:
      "Pre-market only: the seller records the tx hash of the collateral they transferred into the Polaris escrow wallet. The collateral must be an asset the escrow supports on the deal's payment chain (ETH/USDT/USDC on Ethereum or Sepolia, SOL/USDT/USDC on Solana) and the matching escrow address must be set. Recording does NOT lock the collateral yet: it enters collateral_review as PENDING VERIFICATION and only counts as locked (deal moves to awaiting_tge) after the admin verifies recipient, asset, amount, chain and confirmations via verifyEscrow. A tx hash already used on any deal, or previously rejected by an admin, is refused. The collateral itself is held in the same manual multisig escrow wallet — not a smart contract.",
    request: z.object({
      deal_id: z.number().int().positive(),
      actor_name: z.string().trim().min(1).max(40),
      token: z.string().trim().max(200).default(""),
      collateral_tx: z.string().trim().min(4).max(160),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const deal = await getDealOrThrow(db, args.deal_id);
      const listing = await getListingOrThrow(db, deal.listingId);
      if (listing.category !== "premarket") {
        throw new Error("Collateral only applies to pre-market deals.");
      }
      const actorUser = await resolveActor(db, args.token);
      assertParty({
        boundUserId: deal.sellerUserId,
        partyName: deal.sellerName,
        roleLabel: "seller",
        actorName: args.actor_name,
        actorUser,
      });
      if (deal.status !== "paid_escrow") {
        throw new Error(
          "The collateral can only be recorded after the buyer's payment is verified in escrow.",
        );
      }
      if (!(deal.collateralAmount > 0)) {
        throw new Error("This deal has no collateral terms.");
      }
      // Collateral is restricted to the assets the escrow wallets hold on
      // the chain the buyer paid on — anything else cannot be received or
      // verified by the admin and is refused here.
      const supportedByChain: Record<string, string[]> = {
        ethereum: ["ETH", "USDT", "USDC"],
        sepolia: ["ETH", "USDT", "USDC"],
        solana: ["SOL", "USDT", "USDC"],
        "": ["ETH", "SOL", "USDT", "USDC"],
      };
      const supported =
        supportedByChain[deal.paymentChain] ??
        supportedByChain[""] ??
        [];
      if (!supported.includes(deal.collateralCurrency)) {
        throw new Error(
          `Collateral in ${deal.collateralCurrency || "(none)"} is not supported for this deal's payment chain (${deal.paymentChain || "manual payment"}). Supported collateral assets: ${supported.join(", ")}.`,
        );
      }
      const collateralChain =
        deal.collateralCurrency === "SOL"
          ? "solana"
          : deal.paymentChain === "sepolia"
            ? "sepolia"
            : "ethereum";
      const settingMap = await getSettingsMap(db);
      if (!escrowAddressFor(settingMap, collateralChain)) {
        throw new Error(
          "The escrow address for the collateral asset's chain has not been set by the admin; the collateral cannot be recorded.",
        );
      }
      if (
        deal.paymentTx &&
        deal.paymentTx.trim().toLowerCase() ===
          args.collateral_tx.trim().toLowerCase()
      ) {
        throw new Error(
          "This is the buyer's payment tx — the collateral needs its own transfer and its own tx hash.",
        );
      }
      await assertTxUnused(db, args.collateral_tx, deal.id);
      if (
        parseBurnedTxs(deal.rejectedTxs).includes(
          args.collateral_tx.trim().toLowerCase(),
        )
      ) {
        throw new Error(
          "This tx hash was already rejected by the admin for this deal and cannot be recorded again.",
        );
      }
      const now = new Date();
      await db
        .update(schema.deals)
        .set({
          status: "collateral_review",
          collateralTx: args.collateral_tx,
          collateralState: "pending",
          collateralConfirmations: 0,
          collateralVerifiedBy: "",
          collateralAdminNote: "",
          updatedAt: now,
        })
        .where(eq(schema.deals.id, deal.id));
      await systemMessage(
        db,
        deal.id,
        `Seller collateral recorded — ${deal.collateralAmount} ${deal.collateralCurrency} sent to the escrow wallet${deal.paymentChain === "sepolia" ? " on the SEPOLIA TESTNET (chain 11155111) — test funds only, no real value" : ""}. Tx: ${args.collateral_tx}. Status: PENDING ADMIN VERIFICATION — the admin checks the recipient (escrow wallet), asset, amount, chain and confirmations on-chain before the collateral counts as locked. Once verified, the deal moves to AWAITING TGE (estimated TGE: ${deal.tgeDate || "not stated by the seller"}) and both the buyer's payment and the seller's collateral stay in the multisig escrow wallet. After TGE, the settlement window opens here (token contract, TGE evidence, buyer receiving wallet and delivery deadline required) and the seller delivers the token; the admin then verifies the settlement before the multisig owner releases the payment + collateral to the seller, or compensates the buyer from the collateral if the seller fails to deliver.`,
      );
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  verifyEscrow: defineAction({
    description:
      "Admin-only manual verification of a recorded payment or pre-market collateral. The admin checks the tx on-chain — recipient is the escrow address for that chain, asset matches, amount matches the server-computed expectation, chain/network is right, and enough confirmations — and attests each check plus the confirmation count. Approving a payment moves the deal to paid_escrow (escrow funded); approving collateral moves a pre-market deal to awaiting_tge. Rejecting clears the record, returns the deal to the previous step, and burns the tx hash so it can never be recorded again. The server re-validates everything it can itself (deal state, tx uniqueness across all deals, the recorded fee breakdown against the admin fee percent) before accepting the attestation.",
    request: z.object({
      token: z.string().trim().max(200),
      deal_id: z.number().int().positive(),
      kind: z.enum(["payment", "collateral"]),
      decision: z.enum(["approve", "reject"]),
      recipient_ok: z.boolean().default(false),
      asset_ok: z.boolean().default(false),
      amount_ok: z.boolean().default(false),
      chain_ok: z.boolean().default(false),
      confirmations: z.number().int().min(0).max(100000).default(0),
      note: z.string().trim().max(500).default(""),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const admin = await requireAdmin(db, args.token);
      const deal = await getDealOrThrow(db, args.deal_id);
      const now = new Date();
      const settingMap = await getSettingsMap(db);

      if (args.decision === "approve") {
        if (
          !args.recipient_ok ||
          !args.asset_ok ||
          !args.amount_ok ||
          !args.chain_ok
        ) {
          throw new Error(
            "All four checks (recipient, asset, amount, chain) must pass before approval. If one fails, reject the record instead and say why in the note.",
          );
        }
        if (args.confirmations < 1) {
          throw new Error(
            "Enter the number of on-chain confirmations you observed (at least 1) before approving.",
          );
        }
      }

      if (args.kind === "payment") {
        if (deal.status !== "payment_review" || deal.paymentState !== "pending") {
          throw new Error("This deal has no payment awaiting verification.");
        }
        if (args.decision === "approve") {
          // Objective re-checks the server can do itself: the tx must not
          // fund anything else, the recorded breakdown must be internally
          // consistent with the fee percent stored at record time, and
          // the escrow target for the recorded chain must still be set.
          await assertTxUnused(db, deal.paymentTx, deal.id);
          if (deal.totalAmount > 0) {
            const expectedFee = round8(
              (deal.paymentAmount * deal.feePercent) / 100,
            );
            if (
              Math.abs(deal.feeAmount - expectedFee) > 0.000001 ||
              Math.abs(deal.totalAmount - (deal.paymentAmount + deal.feeAmount)) >
                0.000001
            ) {
              throw new Error(
                "The recorded fee breakdown is inconsistent with the deal's fee percent — do not approve; reject the record and have the buyer re-record the payment.",
              );
            }
          }
          if (
            deal.paymentChain !== "" &&
            !escrowAddressFor(settingMap, deal.paymentChain)
          ) {
            throw new Error(
              "The escrow address for this payment's chain is no longer set — restore it in Settings before approving.",
            );
          }
          await db
            .update(schema.deals)
            .set({
              status: "paid_escrow",
              paymentState: "verified",
              paymentConfirmations: args.confirmations,
              paymentVerifiedBy: admin.email,
              paymentAdminNote: args.note,
              updatedAt: now,
            })
            .where(eq(schema.deals.id, deal.id));
          await systemMessage(
            db,
            deal.id,
            `Payment VERIFIED by the admin (${admin.email}) — recipient, asset, amount and chain checked on-chain with ${args.confirmations} confirmation(s). Tx: ${deal.paymentTx}. The deal is now ESCROW FUNDED${deal.paymentChain === "sepolia" ? " on the SEPOLIA TESTNET (test funds only, no real value)" : ""}. Funds stay in the multisig escrow wallet until settlement.${args.note ? ` Admin note: ${args.note}` : ""}`,
          );
        } else {
          const burned = parseBurnedTxs(deal.rejectedTxs);
          const txLower = deal.paymentTx.trim().toLowerCase();
          if (txLower && !burned.includes(txLower)) burned.push(txLower);
          await db
            .update(schema.deals)
            .set({
              status: "awaiting_payment",
              paymentTx: "",
              paymentChain: "",
              paymentAmount: 0,
              feePercent: 0,
              feeAmount: 0,
              totalAmount: 0,
              payerWallet: "",
              paymentState: "rejected",
              paymentConfirmations: 0,
              paymentVerifiedBy: admin.email,
              paymentAdminNote: args.note,
              rejectedTxs: JSON.stringify(burned),
              updatedAt: now,
            })
            .where(eq(schema.deals.id, deal.id));
          await systemMessage(
            db,
            deal.id,
            `Payment REJECTED by the admin (${admin.email}). Tx: ${deal.paymentTx}. The recorded payment did not pass verification and the tx hash cannot be recorded again. The deal is back to AWAITING PAYMENT — the buyer must send the correct amount to the escrow wallet and record the new tx.${args.note ? ` Admin note: ${args.note}` : ""}`,
          );
        }
      } else {
        if (
          deal.status !== "collateral_review" ||
          deal.collateralState !== "pending"
        ) {
          throw new Error("This deal has no collateral awaiting verification.");
        }
        if (args.decision === "approve") {
          await assertTxUnused(db, deal.collateralTx, deal.id);
          await db
            .update(schema.deals)
            .set({
              status: "awaiting_tge",
              collateralState: "verified",
              collateralConfirmations: args.confirmations,
              collateralVerifiedBy: admin.email,
              collateralAdminNote: args.note,
              updatedAt: now,
            })
            .where(eq(schema.deals.id, deal.id));
          await systemMessage(
            db,
            deal.id,
            `Seller collateral VERIFIED by the admin (${admin.email}) — recipient, asset, amount and chain checked on-chain with ${args.confirmations} confirmation(s). ${deal.collateralAmount} ${deal.collateralCurrency} is now LOCKED in escrow. Tx: ${deal.collateralTx}. The deal is now AWAITING TGE (estimated TGE: ${deal.tgeDate || "not stated by the seller"}).${args.note ? ` Admin note: ${args.note}` : ""}`,
          );
        } else {
          const burned = parseBurnedTxs(deal.rejectedTxs);
          const txLower = deal.collateralTx.trim().toLowerCase();
          if (txLower && !burned.includes(txLower)) burned.push(txLower);
          await db
            .update(schema.deals)
            .set({
              status: "paid_escrow",
              collateralTx: "",
              collateralState: "rejected",
              collateralConfirmations: 0,
              collateralVerifiedBy: admin.email,
              collateralAdminNote: args.note,
              rejectedTxs: JSON.stringify(burned),
              updatedAt: now,
            })
            .where(eq(schema.deals.id, deal.id));
          await systemMessage(
            db,
            deal.id,
            `Seller collateral REJECTED by the admin (${admin.email}). Tx: ${deal.collateralTx}. The recorded collateral did not pass verification and the tx hash cannot be recorded again. The deal is back to ESCROW FUNDED — the seller must lock ${deal.collateralAmount} ${deal.collateralCurrency} into the escrow wallet and record the new tx.${args.note ? ` Admin note: ${args.note}` : ""}`,
          );
        }
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  getAuthState: defineAction({
    description:
      "Reports which sign-in providers are configured, resolves a stored session token to its user (including whether that user has the admin role), and whether any admin account exists yet. Google and X OAuth are only reported as configured when real provider credentials exist on the server; none are configured, so the client must show those options as setup-required.",
    request: z.object({ token: z.string().trim().max(200).default("") }),
    response: z.object({
      google_configured: z.boolean(),
      x_configured: z.boolean(),
      admin_exists: z.boolean(),
      user: authUserShape.nullable(),
    }),
    async handler(ctx, args): Promise<{
      google_configured: boolean;
      x_configured: boolean;
      admin_exists: boolean;
      user: z.infer<typeof authUserShape> | null;
    }> {
      const db = ctx.db<typeof schema>();
      const row = await resolveSessionUser(db, args.token);
      return {
        google_configured: false,
        x_configured: false,
        admin_exists: await adminExists(db),
        user: row ? toAuthUser(row) : null,
      };
    },
  }),

  signUpWithEmail: defineAction({
    description:
      "Creates an email account (password stored only as a PBKDF2 digest with a per-user salt) and returns a session token.",
    request: z.object({
      email: z.string().trim().toLowerCase().email().max(120),
      password: z.string().min(8).max(200),
      display_name: z.string().trim().min(1).max(40),
    }),
    response: authResponse,
    async handler(ctx, args): Promise<z.infer<typeof authResponse>> {
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select()
        .from(schema.users)
        .where(eq(schema.users.email, args.email))
        .limit(1);
      if (existing[0]) {
        throw new Error(
          "An account with this email already exists. Sign in instead.",
        );
      }
      const salt = randomHex(16);
      const hash = await hashPassword(args.password, salt);
      const inserted = await db
        .insert(schema.users)
        .values({
          email: args.email,
          displayName: args.display_name,
          passwordHash: hash,
          passwordSalt: salt,
        })
        .returning({ id: schema.users.id });
      const row = inserted[0];
      if (!row) throw new Error("Failed to create the account.");
      const token = await createSession(db, row.id);
      return {
        token,
        user: { email: args.email, display_name: args.display_name, is_admin: false },
      };
    },
  }),

  signInWithEmail: defineAction({
    description:
      "Verifies an email + password against the stored PBKDF2 digest and returns a fresh session token.",
    request: z.object({
      email: z.string().trim().toLowerCase().email().max(120),
      password: z.string().min(1).max(200),
    }),
    response: authResponse,
    async handler(ctx, args): Promise<z.infer<typeof authResponse>> {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.users)
        .where(eq(schema.users.email, args.email))
        .limit(1);
      const u = rows[0];
      if (!u) throw new Error("Email or password is incorrect.");
      const hash = await hashPassword(args.password, u.passwordSalt);
      if (hash !== u.passwordHash) {
        throw new Error("Email or password is incorrect.");
      }
      const token = await createSession(db, u.id);
      return { token, user: toAuthUser(u) };
    },
  }),

  signOut: defineAction({
    description: "Deletes the given session token so it can no longer be used.",
    request: z.object({ token: z.string().trim().max(200) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      if (args.token) {
        await db
          .delete(schema.authSessions)
          .where(eq(schema.authSessions.token, args.token));
      }
      return { ok: true };
    },
  }),

  setEscrowAddress: defineAction({
    description:
      "Sets the multisig escrow wallet address shown to buyers as the payment destination. Admin only — the session token must belong to a user with the admin role.",
    request: z.object({
      token: z.string().trim().max(200),
      address: z.string().trim().max(120),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await requireAdmin(db, args.token);
      await db
        .insert(schema.settings)
        .values({ key: "escrow_address", value: args.address })
        .onConflictDoUpdate({
          target: schema.settings.key,
          set: { value: args.address },
        });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  claimAdmin: defineAction({
    description:
      "First-admin bootstrap for the separate Admin web: while no admin account exists yet, the signed-in email user who calls this becomes the first admin. There is no hardcoded admin password or email; once an admin exists this action always refuses, and later admins are granted the role by an existing admin via setUserRole.",
    request: z.object({ token: z.string().trim().max(200) }),
    response: z.object({ user: authUserShape }),
    async handler(ctx, args): Promise<{ user: z.infer<typeof authUserShape> }> {
      const db = ctx.db<typeof schema>();
      const user = await resolveSessionUser(db, args.token);
      if (!user) {
        throw new Error(
          "Sign in with an email account first, then claim the admin role.",
        );
      }
      if (await adminExists(db)) {
        throw new Error(
          "An admin account already exists. Ask the current admin to grant your account the admin role from the Admin web (Users section).",
        );
      }
      await db
        .update(schema.users)
        .set({ role: "admin" })
        .where(eq(schema.users.id, user.id));
      ctx.invalidateQueries();
      return { user: { ...toAuthUser(user), is_admin: true } };
    },
  }),

  getAdminState: defineAction({
    description:
      "Loads everything the separate Admin web shows: listings, offers, deals, registered users with roles, the AI Admin verification queue (deals with their latest AI review), and the escrow/fee settings. Admin only.",
    request: z.object({ token: z.string().trim().max(200) }),
    response: z.object({
      listings: z.array(listingShape),
      offers: z.array(offerShape),
      deals: z.array(dealShape),
      users: z.array(
        z.object({
          id: z.number(),
          email: z.string(),
          display_name: z.string(),
          role: z.enum(["user", "admin"]),
          created_at: z.string(),
        }),
      ),
      ai_reviews: z.array(
        z.object({
          id: z.number(),
          deal_id: z.number(),
          body: z.string(),
          created_at: z.string(),
        }),
      ),
      escrow_eth_address: z.string(),
      escrow_sol_address: z.string(),
      escrow_sepolia_address: z.string(),
      fee_percent: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireAdmin(db, args.token);
      const [listingRows, offerRows, dealRows, userRows, aiRows, settingRows] =
        await Promise.all([
          db
            .select()
            .from(schema.listings)
            .orderBy(desc(schema.listings.id)),
          db.select().from(schema.offers).orderBy(desc(schema.offers.id)),
          db.select().from(schema.deals).orderBy(desc(schema.deals.id)),
          db.select().from(schema.users).orderBy(asc(schema.users.id)),
          db
            .select()
            .from(schema.messages)
            .where(eq(schema.messages.senderRole, "ai"))
            .orderBy(desc(schema.messages.id)),
          db.select().from(schema.settings),
        ]);
      const titleById = new Map(listingRows.map((l) => [l.id, l.title]));
      const categoryById = new Map(
        listingRows.map((l) => [l.id, l.category]),
      );
      const settingMap = new Map(settingRows.map((s) => [s.key, s.value]));
      const feeRaw = Number(settingMap.get("fee_percent") ?? "");
      return {
        listings: listingRows.map(toListing),
        offers: offerRows.map(toOffer),
        deals: dealRows.map((d) =>
          toDeal(
            d,
            titleById.get(d.listingId) ?? "Listing",
            categoryById.get(d.listingId) ?? "points",
          ),
        ),
        users: userRows.map((u) => ({
          id: u.id,
          email: u.email,
          display_name: u.displayName,
          role: u.role,
          created_at: u.createdAt.toISOString(),
        })),
        ai_reviews: aiRows.map((m) => ({
          id: m.id,
          deal_id: m.dealId,
          body: m.body,
          created_at: m.createdAt.toISOString(),
        })),
        escrow_eth_address: settingMap.get("escrow_eth_address") ?? "",
        escrow_sol_address: settingMap.get("escrow_sol_address") ?? "",
        escrow_sepolia_address:
          settingMap.get("escrow_sepolia_address") ?? "",
        fee_percent: Number.isFinite(feeRaw) && feeRaw > 0 ? feeRaw : 0,
      };
    },
  }),

  setUserRole: defineAction({
    description:
      "Grants or removes the admin role on a registered email account. Admin only; an admin cannot remove their own role, and the last remaining admin cannot be demoted.",
    request: z.object({
      token: z.string().trim().max(200),
      user_id: z.number().int().positive(),
      role: z.enum(["user", "admin"]),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const actor = await requireAdmin(db, args.token);
      const targetRows = await db
        .select()
        .from(schema.users)
        .where(eq(schema.users.id, args.user_id))
        .limit(1);
      const target = targetRows[0];
      if (!target) throw new Error("User not found.");
      if (args.role === "user" && target.role === "admin") {
        const admins = await db
          .select({ id: schema.users.id })
          .from(schema.users)
          .where(eq(schema.users.role, "admin"));
        if (admins.length <= 1) {
          throw new Error(
            "This is the only admin account. Grant another account the admin role first, then demote this one.",
          );
        }
        if (target.id === actor.id) {
          throw new Error(
            "You cannot remove your own admin role. Ask another admin to do it.",
          );
        }
      }
      await db
        .update(schema.users)
        .set({ role: args.role })
        .where(eq(schema.users.id, target.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  aiHelp: defineAction({
    description:
      "AI Help assistant for buyers and sellers: answers how-to questions about Polaris OTC (sign up/sign in, listings, Buy Now, offers, ETH/SOL escrow checkout, deal room, chat, AI verification, disputes, release, refund) and gives the next step for the user's current page/deal context. It only uses facts loaded from the database in this action — it never invents a transaction status, escrow address, fee, or verification result, and it sends fund decisions to the human admin.",
    request: z.object({
      question: z.string().trim().min(1).max(500),
      page: z.string().trim().max(60).default(""),
      deal_id: z.number().int().positive().nullable().default(null),
    }),
    response: z.object({ answer: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const settingRows = await db.select().from(schema.settings);
      const settingMap = new Map(settingRows.map((s) => [s.key, s.value]));
      const ethSet = (settingMap.get("escrow_eth_address") ?? "") !== "";
      const solSet = (settingMap.get("escrow_sol_address") ?? "") !== "";
      const sepoliaSet =
        (settingMap.get("escrow_sepolia_address") ?? "") !== "";
      const feeRaw = Number(settingMap.get("fee_percent") ?? "");
      const feePercent =
        Number.isFinite(feeRaw) && feeRaw > 0 ? feeRaw : 0;

      let dealContext = "The user has not opened a specific deal.";
      if (args.deal_id) {
        const dealRows = await db
          .select()
          .from(schema.deals)
          .where(eq(schema.deals.id, args.deal_id))
          .limit(1);
        const deal = dealRows[0];
        if (deal) {
          const listing = await getListingOrThrow(db, deal.listingId);
          const aiRows = await db
            .select()
            .from(schema.messages)
            .where(eq(schema.messages.dealId, deal.id))
            .orderBy(desc(schema.messages.id));
          const lastAi = aiRows.find((m) => m.senderRole === "ai");
          dealContext = [
            `The user is looking at deal #${deal.id} for "${listing.title}".`,
            `Real deal status (from the database): ${deal.status}.`,
            `Price: ${deal.price} ${deal.currency}. Buyer: ${deal.buyerName}. Seller: ${deal.sellerName}.`,
            `Payment recorded: ${deal.paymentTx ? `yes, tx ${deal.paymentTx} on ${deal.paymentChain || "manual record"}, total paid ${deal.totalAmount} (price ${deal.paymentAmount} + fee ${deal.feeAmount}); admin verification: ${deal.paymentState === "pending" ? "PENDING — not yet verified, the deal is NOT funded yet" : deal.paymentState === "rejected" ? "REJECTED by the admin — the buyer must pay again and record the new tx" : `verified by ${deal.paymentVerifiedBy || "the admin"} (${deal.paymentConfirmations} confirmations)`}` : "no payment recorded yet"}.`,
            `Delivery proof: ${deal.deliveryProof || "(none yet)"}.`,
            `Pre-market (only when the listing category is premarket): listing category is ${listing.category}; token ${listing.tokenSymbol || "-"}; estimated TGE ${deal.tgeDate || listing.estTge || "-"}; seller collateral ${deal.collateralAmount} ${deal.collateralCurrency}, collateral tx: ${deal.collateralTx || "(not recorded yet)"}, collateral admin verification: ${deal.collateralTx ? (deal.collateralState === "pending" ? "PENDING — not yet verified, not locked" : deal.collateralState === "rejected" ? "REJECTED by the admin" : `verified (${deal.collateralConfirmations} confirmations)`) : "(not recorded)"}; settlement record: token contract ${deal.tokenContract || "(not set)"}, buyer receiving wallet ${deal.buyerReceiveWallet || "(not set)"}, delivery deadline ${deal.deliveryDeadline || "(not set)"}.`,
            `Dispute: ${deal.disputeReason ? `open — ${deal.disputeReason}` : "none"}.`,
            `Latest AI Admin verification in this deal room: ${lastAi ? lastAi.body : "(the AI Admin has not reviewed this deal yet)"}.`,
          ].join("\n");
        }
      }

      const answer = await ctx.inference.complete(
        [
          "You are AI Help inside Polaris OTC, an OTC marketplace for airdrop points, whitelist spots, NFTs, and pre-market token allocations (sold before TGE) with manual multisig escrow. Answer the user's question in clear, friendly English. Be concise: short steps, plain words. Always end with one clear next step the user can take right now, based on their context below.",
          "",
          "HOW THE APP WORKS (only state these facts):",
          "- Sign up / Sign in: open the app and pick Sign up (display name + email + password of at least 8 characters) or Sign in with an existing email account. Google and X buttons show 'Setup required' — those logins are not configured yet, so use email, Connect Wallet, or continue as guest with a nickname.",
          "- Create a listing (seller): in the OTC Market tab, open the sell form, fill in title, category (Points Airdrop / Whitelist / NFT / Pre-Market), project, amount and unit, price and currency (USDT, USDC, SOL, ETH), chain, and a description, then publish. Your display name is the seller name.",
          "- Pre-Market listings: for selling a token allocation or points before the token's TGE. The seller fills in the token symbol, the number of tokens, the price PER TOKEN (the deal total is price per token × number of tokens), the settlement chain where the token will be delivered after TGE, the estimated TGE, and the seller collateral (amount + currency) they will lock into the escrow wallet. Collateral must be an asset the escrow supports on the payment chain (ETH/USDT/USDC on Ethereum or Sepolia, SOL/USDT/USDC on Solana). Pre-market deal flow: the buyer pays into escrow as usual and the payment waits for admin verification; then the seller transfers the collateral to the same escrow wallet and records its tx hash in the deal room — the collateral also waits for admin verification, and only then does the deal move to 'Awaiting TGE'; after TGE either party opens the settlement window in the deal room, which requires the token contract address, TGE evidence, the buyer's receiving wallet and a delivery deadline; the seller delivers the token to that wallet by the deadline and pastes the delivery tx; the buyer confirms receipt; the admin verifies the settlement in the Admin web and the multisig owner manually releases the payment AND the collateral to the seller. If the seller fails to deliver, the admin can close the deal as compensated: the buyer is refunded and receives the seller's collateral as compensation. Like all Polaris escrow, this is a manual multisig escrow wallet, NOT a trustless smart contract.",
          "- Buy Now (buyer): on a listing, Buy Now creates a deal at the asking price and opens the deal room. Status starts at 'Awaiting payment'.",
          "- Make an offer (buyer): on a listing, send an offer with your price and a short message. The seller accepts or rejects it; an accepted offer becomes a deal at the offered price.",
          "- Checkout / pay escrow: only the buyer pays, inside the deal room's escrow panel. Step 1 of 2: choose ETH on Ethereum or SOL on Solana and connect the wallet for that chain. If the listing currency differs from the payment asset, the buyer enters the rate both sides agreed (the app does not set market rates). The checkout shows price + platform fee = total; the fee percent comes from the admin's setting and the fee and total are calculated by the server, not by the buyer's app. Step 2 of 2: the payment is simulated first, then a confirmation summary appears; only after confirming does the wallet ask for a signature. The money goes to the platform's escrow wallet address for that chain. A manual option exists too: transfer outside the app, then paste the tx hash in the deal room to record it. IMPORTANT: recording a payment (wallet or manual) does not fund the deal by itself — the payment sits at 'Pending verification' until the admin checks the recipient, asset, amount, chain and confirmations on-chain in the Admin web; only then does the deal become 'Escrow funded'. A tx hash can only ever be recorded once across all deals, and a hash the admin rejected can never be recorded again.",
          "- Sepolia testnet mode: in the checkout, ETH payments can be switched from Ethereum mainnet to the Sepolia testnet (chain 11155111) to try the full flow with test ETH that has no real value. The wallet is asked to switch to Sepolia, the payment is simulated on Sepolia first, then signed; the tx goes to the separate Sepolia escrow address the admin sets in the Admin web (Sepolia checkout stays disabled until that address is set). Testnet payments are recorded as payment_chain 'sepolia' and labelled TESTNET in the deal room, so they never mix with mainnet records. For pre-market deals paid on Sepolia, the seller's collateral is also locked on Sepolia. Solana has no testnet mode in this app.",
          "- Deal room & chat: My Deals tab lists your deals; open one to chat with the other party. System messages record every step. Only the buyer and seller of that deal can post and act.",
          "- Delivery: after the payment is in escrow, the seller delivers the asset and pastes the delivery proof (tx hash or note). The buyer then checks the asset and taps Confirm Received.",
          "- AI verification: anyone in the deal room can tap 'Ask the AI Admin to verify this deal'. The AI Admin reads the deal status, payment tx, delivery proof, and chat, then posts a verdict (SAFE / NEEDS MORE EVIDENCE / HIGH RISK) plus a recommendation. The AI never holds funds and never decides releases or refunds.",
          "- Dispute: after payment, buyer or seller can open a dispute in the escrow panel with a reason. Funds stay locked in escrow while disputed.",
          "- Release: after the buyer confirms receipt, the human multisig owner (the admin) approves the release in the separate Admin web and sends the transfer manually from the multisig wallet; the decision is recorded in the app. This is not a smart-contract escrow.",
          "- Refund: only the admin/multisig owner can decide a refund, and only from a dispute or before the buyer confirms receipt. The listing becomes active again after a refund.",
          "",
          "LIVE PLATFORM FACTS (from the database — the only numbers and addresses you may state):",
          `- ETH escrow address: ${ethSet ? "set by the admin (shown in the deal room's escrow panel)" : "NOT SET yet — the admin has not set it, so ETH checkout is disabled until they do"}.`,
          `- SOL escrow address: ${solSet ? "set by the admin (shown in the deal room's escrow panel)" : "NOT SET yet — the admin has not set it, so SOL checkout is disabled until they do"}.`,
          `- Sepolia testnet escrow address: ${sepoliaSet ? "set by the admin — Sepolia testnet checkout is available for trying the flow with test ETH" : "NOT SET yet — Sepolia testnet checkout is disabled until the admin sets it in the Admin web"}.`,
          `- Platform fee: ${feePercent}% of the price, added on top for the buyer at checkout.`,
          "",
          "USER CONTEXT:",
          `Current page/view: ${args.page || "app"}.`,
          dealContext,
          "",
          "STRICT RULES:",
          "- Never invent or guess a transaction status, tx hash, escrow address, fee, balance, or verification result. If the context above does not contain it, say you cannot see it and point the user to the deal room (My Deals tab) where the real status and evidence are shown.",
          "- Never promise that funds will be released or refunded. Release and refund decisions belong only to the human admin (multisig owner) in the Admin web; for anything needing that decision, tell the user to open the deal room, use the chat, and/or open a dispute so the admin can review it.",
          "- If the question is unrelated to using Polaris OTC, politely bring it back to how you can help with the app.",
          "",
          `User question: ${args.question}`,
        ].join("\n"),
        { schema: z.string() },
      );
      return { answer };
    },
  }),
} satisfies ActionsModule;
