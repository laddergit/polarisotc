import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const listings = sqliteTable("listings", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  category: text("category", {
    enum: ["points", "whitelist", "nft", "premarket"],
  }).notNull(),
  project: text("project").notNull(),
  amount: real("amount").notNull(),
  unit: text("unit").notNull(),
  price: real("price").notNull(),
  // Pre-market only (category = "premarket"): the token being sold before
  // its TGE, the seller's estimated TGE date (free text, e.g. "2027-03-15"
  // or "Q1 2027"), and the seller collateral locked in escrow until
  // settlement. For pre-market listings `price` is the price PER TOKEN and
  // `amount` is the number of tokens; the deal total is price × amount.
  // `chain` carries the settlement chain for pre-market listings.
  tokenSymbol: text("token_symbol").notNull().default(""),
  estTge: text("est_tge").notNull().default(""),
  collateralAmount: real("collateral_amount").notNull().default(0),
  collateralCurrency: text("collateral_currency").notNull().default(""),
  currency: text("currency", {
    enum: ["USDT", "USDC", "SOL", "ETH"],
  }).notNull(),
  chain: text("chain").notNull().default(""),
  sellerName: text("seller_name").notNull(),
  // Account binding: when the listing was created by a signed-in email
  // account, this is that account's user id and seller actions on the
  // listing require that account's session — a matching nickname alone is
  // not enough. Null for legacy guest/wallet-created listings.
  sellerUserId: integer("seller_user_id"),
  description: text("description").notNull().default(""),
  status: text("status", {
    enum: ["active", "in_deal", "sold", "cancelled"],
  })
    .notNull()
    .default("active"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const offers = sqliteTable("offers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  listingId: integer("listing_id")
    .notNull()
    .references(() => listings.id),
  buyerName: text("buyer_name").notNull(),
  // Same account binding as listings.sellerUserId, for the offer's buyer.
  buyerUserId: integer("buyer_user_id"),
  price: real("price").notNull(),
  message: text("message").notNull().default(""),
  status: text("status", { enum: ["pending", "accepted", "rejected"] })
    .notNull()
    .default("pending"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const deals = sqliteTable("deals", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  listingId: integer("listing_id")
    .notNull()
    .references(() => listings.id),
  buyerName: text("buyer_name").notNull(),
  sellerName: text("seller_name").notNull(),
  // Account binding copied from the listing/offer at deal creation: when
  // set, that side's actions (pay, deliver, confirm, dispute, chat,
  // collateral, settlement) require that account's session token — a
  // matching nickname alone is refused. Null for guest/wallet parties.
  buyerUserId: integer("buyer_user_id"),
  sellerUserId: integer("seller_user_id"),
  price: real("price").notNull(),
  currency: text("currency", {
    enum: ["USDT", "USDC", "SOL", "ETH"],
  }).notNull(),
  status: text("status", {
    enum: [
      "awaiting_payment",
      // A payment (wallet or manual) has been recorded but the admin has
      // NOT verified it yet — the deal is not funded in this state.
      "payment_review",
      "paid_escrow",
      // Pre-market only: collateral recorded, awaiting admin verification
      // before it counts as locked (deal then moves to awaiting_tge).
      "collateral_review",
      "delivered",
      "confirmed",
      "disputed",
      "released",
      "refunded",
      "cancelled",
      // Pre-market only: buyer payment AND seller collateral are both in
      // escrow and the deal waits for the token's TGE; then the settlement
      // window opens for the seller to deliver the token; if the seller
      // fails to deliver, the admin can close the deal as "compensated"
      // (buyer refunded and paid the seller's collateral as compensation).
      "awaiting_tge",
      "settlement_window",
      "compensated",
    ],
  })
    .notNull()
    .default("awaiting_payment"),
  paymentTx: text("payment_tx").notNull().default(""),
  // "sepolia" = an ETH payment made on the Sepolia testnet (chain
  // 11155111) to the separate Sepolia escrow address, so testnet trial
  // deals never mix with mainnet records.
  paymentChain: text("payment_chain", {
    enum: ["ethereum", "solana", "sepolia", ""],
  })
    .notNull()
    .default(""),
  paymentAmount: real("payment_amount").notNull().default(0),
  feePercent: real("fee_percent").notNull().default(0),
  feeAmount: real("fee_amount").notNull().default(0),
  totalAmount: real("total_amount").notNull().default(0),
  payerWallet: text("payer_wallet").notNull().default(""),
  // Manual admin verification of the recorded payment. A recorded payment
  // starts "pending"; only an admin who checked the recipient, asset,
  // amount, chain and confirmations on-chain (verifyEscrow action) can set
  // it "verified" — that is what moves the deal to paid_escrow. "" means
  // no wallet/manual payment recorded through the hardened flow (legacy
  // rows with a payment tx are reported as verified by the API layer).
  paymentState: text("payment_state", {
    enum: ["", "pending", "verified", "rejected"],
  })
    .notNull()
    .default(""),
  paymentConfirmations: integer("payment_confirmations").notNull().default(0),
  paymentVerifiedBy: text("payment_verified_by").notNull().default(""),
  paymentAdminNote: text("payment_admin_note").notNull().default(""),
  // Same verification lifecycle for the pre-market seller collateral.
  collateralState: text("collateral_state", {
    enum: ["", "pending", "verified", "rejected"],
  })
    .notNull()
    .default(""),
  collateralConfirmations: integer("collateral_confirmations")
    .notNull()
    .default(0),
  collateralVerifiedBy: text("collateral_verified_by").notNull().default(""),
  collateralAdminNote: text("collateral_admin_note").notNull().default(""),
  // JSON array of tx hashes an admin rejected for this deal (payment or
  // collateral). A rejected hash is burned: it can never be recorded again
  // on any deal, so a rejected fake cannot be recycled after a rejection.
  rejectedTxs: text("rejected_txs").notNull().default(""),
  // Pre-market settlement requirements, recorded when the settlement
  // window opens: the token contract (proof of TGE), the TGE evidence
  // (announcement / explorer link or note), the wallet the buyer receives
  // the token at, and the delivery deadline (YYYY-MM-DD).
  tokenContract: text("token_contract").notNull().default(""),
  tgeEvidence: text("tge_evidence").notNull().default(""),
  buyerReceiveWallet: text("buyer_receive_wallet").notNull().default(""),
  deliveryDeadline: text("delivery_deadline").notNull().default(""),
  deliveryProof: text("delivery_proof").notNull().default(""),
  disputeReason: text("dispute_reason").notNull().default(""),
  // Pre-market snapshot copied from the listing when the deal is created:
  // the seller collateral terms, the tx hash the seller recorded when
  // locking the collateral into the escrow wallet, and the estimated TGE.
  collateralAmount: real("collateral_amount").notNull().default(0),
  collateralCurrency: text("collateral_currency").notNull().default(""),
  collateralTx: text("collateral_tx").notNull().default(""),
  tgeDate: text("tge_date").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const messages = sqliteTable("messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  dealId: integer("deal_id")
    .notNull()
    .references(() => deals.id),
  senderRole: text("sender_role", {
    enum: ["buyer", "seller", "ai", "system"],
  }).notNull(),
  senderName: text("sender_name").notNull(),
  body: text("body").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull().default(""),
});

// Accounts for email sign-up / sign-in. Passwords are never stored raw:
// passwordHash is a PBKDF2-SHA256 digest derived with the per-user random
// salt in passwordSalt.
export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  email: text("email").notNull().unique(),
  displayName: text("display_name").notNull(),
  passwordHash: text("password_hash").notNull(),
  passwordSalt: text("password_salt").notNull(),
  // "admin" unlocks the separate Admin web (escrow settings, fee, multisig
  // release/refund decisions, user roles). Everyone else stays "user".
  // The first admin is created via the claimAdmin bootstrap action — there
  // is no hardcoded admin email or password anywhere.
  role: text("role", { enum: ["user", "admin"] })
    .notNull()
    .default("user"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const authSessions = sqliteTable("auth_sessions", {
  token: text("token").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
});
