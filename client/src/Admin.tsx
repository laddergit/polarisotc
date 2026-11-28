// The separate Polaris OTC Admin web. It shares the app's backend and data,
// but every sensitive action is re-checked on the server: the session token
// must belong to an email account with the admin role. Guests, wallet-only
// users, and regular accounts never see this console — they get the sign-in
// gate or a no-access notice instead. The first admin is created with the
// claimAdmin bootstrap (no hardcoded password or email anywhere).

import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import logoUrl from "./assets/polaris-logo.png";
import {
CATEGORY_LABEL,
STATUS_META,
btnDanger,
btnGhost,
btnPrimary,
cardCls,
fmtNum,
fmtTime,
inputCls,
labelCls,
toneColor,
type AuthUser,
} from "./App";

const FIELDS = actionFields<typeof Actions>();

type AdminState = ApiResponse<typeof api, "getAdminState">;
type AdminDeal = AdminState["deals"][number];
type AdminSection =
  | "overview"
  | "deals"
  | "disputes"
  | "ai"
  | "listings"
  | "offers"
  | "users"
  | "settings";

const SECTIONS: { key: AdminSection; label: string }[] = [
  { key: "overview", label: "Overview" },
  { key: "deals", label: "Deals" },
  { key: "disputes", label: "Disputes" },
  { key: "ai", label: "AI Verification" },
  { key: "listings", label: "Listings" },
  { key: "offers", label: "Offers" },
  { key: "users", label: "Users" },
  { key: "settings", label: "Settings" },
];

export function AdminView({
  token,
  user,
  adminExists,
  onEmailAuth,
  onUserUpdated,
  onSignOut,
  onBackToApp,
  onBackToLanding,
  onOpenDeal,
  onDone,
  onError,
}: {
  token: string;
  user: AuthUser | null;
  adminExists: boolean;
  onEmailAuth: (token: string, user: AuthUser) => void;
  onUserUpdated: (user: AuthUser) => void;
  onSignOut: () => void;
  onBackToApp: () => void;
  onBackToLanding: () => void;
  onOpenDeal: (id: number) => void;
  onDone: () => void;
  onError: (e: unknown) => void;
}) {
  return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-16 lg:px-20">
      <div className="flex flex-wrap items-center gap-3 pt-5">
        <img
          src={logoUrl}
          alt="Polaris OTC logo"
          className="h-9 w-9 rounded-full bg-[#fcfcfc]"
        />
        <span className="ap-mono text-sm font-bold tracking-[0.18em]">
          POLARIS OTC — ADMIN
        </span>
        <span className="ap-mono ml-auto flex items-center gap-2 text-[11px] uppercase tracking-wider text-[var(--dim)]">
          <span className="inline-block h-2 w-2 rounded-full bg-[var(--accent)]" />
          {user ? `Admin area · ${user.email}` : "Admin area · sign in required"}
        </span>
        <button
          type="button"
          onClick={onBackToApp}
          className="ap-mono text-[11px] font-bold uppercase tracking-wider underline underline-offset-4"
        >
          User app
        </button>
        <button
          type="button"
          onClick={onBackToLanding}
          className="ap-mono text-[11px] font-bold uppercase tracking-wider text-[var(--dim)] underline underline-offset-4"
        >
          Landing
        </button>
      </div>

      {!user && (
        <AdminSignIn onEmailAuth={onEmailAuth} onError={onError} />
      )}

      {user && !user.is_admin && (
        <AdminGate
          token={token}
          user={user}
          adminExists={adminExists}
          onUserUpdated={onUserUpdated}
          onSignOut={onSignOut}
          onError={onError}
        />
      )}

      {user?.is_admin && (
        <AdminConsole
          token={token}
          user={user}
          onSignOut={onSignOut}
          onOpenDeal={onOpenDeal}
          onDone={onDone}
          onError={onError}
        />
      )}
    </main>
  );
}

/* ---------- gate: email sign-in for admins ---------- */

function AdminSignIn({
  onEmailAuth,
  onError,
}: {
  onEmailAuth: (token: string, user: AuthUser) => void;
  onError: (e: unknown) => void;
}) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [formError, setFormError] = useState("");

  const signUp = useMutation({
    mutationFn: async () =>
      await api.signUpWithEmail({
        email,
        password,
        display_name: displayName.trim(),
      }),
    onSuccess: (r) => onEmailAuth(r.token, r.user),
    onError,
  });
  const signIn = useMutation({
    mutationFn: async () => await api.signInWithEmail({ email, password }),
    onSuccess: (r) => onEmailAuth(r.token, r.user),
    onError,
  });
  const busy = signUp.isPending || signIn.isPending;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!email.includes("@")) {
      setFormError("Enter a valid email address.");
      return;
    }
    if (mode === "signup") {
      if (!displayName.trim()) {
        setFormError("Enter a display name.");
        return;
      }
      if (password.length < 8) {
        setFormError("Password must be at least 8 characters.");
        return;
      }
      setFormError("");
      signUp.mutate();
    } else {
      if (!password) {
        setFormError("Enter your password.");
        return;
      }
      setFormError("");
      signIn.mutate();
    }
  };

  return (
    <section className="mx-auto mt-10 w-full max-w-md">
      <h1 className="text-3xl leading-tight">Admin sign in</h1>
      <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">
        This is the separate admin web for Polaris OTC. Only an email account
        with the admin role can enter. Wallet and guest entry never get admin
        access.
      </p>
      <div
        className="mt-6 grid grid-cols-2 gap-2"
        role="group"
        aria-label="Sign in or sign up"
      >
        {(
          [
            ["signin", "Sign in"],
            ["signup", "Sign up"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={mode === key}
            onClick={() => {
              setMode(key);
              setFormError("");
            }}
            className={`ap-mono h-12 rounded-lg text-xs font-bold uppercase tracking-wider transition-colors duration-300 ${
              mode === key
                ? "bg-[var(--panel)] text-[var(--panel-ink)]"
                : "border border-[var(--border)] text-[var(--dim)] hover:border-[var(--text)] hover:text-[var(--text)]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <form onSubmit={submit} className={`${cardCls} mt-4`}>
        {mode === "signup" && (
          <div>
            <label htmlFor="admin-name" className={labelCls}>
              Display name
            </label>
            <input
              id="admin-name"
              {...FIELDS.signUpWithEmail.display_name}
              className={inputCls}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="e.g. hasan"
              autoComplete="nickname"
            />
          </div>
        )}
        <div className={mode === "signup" ? "mt-4" : ""}>
          <label htmlFor="admin-email" className={labelCls}>
            Admin email
          </label>
          <input
            id="admin-email"
            {...FIELDS.signInWithEmail.email}
            className={inputCls}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@email.com"
            autoComplete="email"
          />
        </div>
        <div className="mt-4">
          <label htmlFor="admin-password" className={labelCls}>
            Password{mode === "signup" ? " (min. 8 characters)" : ""}
          </label>
          <input
            id="admin-password"
            type="password"
            {...FIELDS.signUpWithEmail.password}
            className={inputCls}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
          />
        </div>
        {formError && (
          <p className="mt-3 text-sm font-semibold text-[var(--red)]">
            {formError}
          </p>
        )}
        <button type="submit" className={`${btnPrimary} mt-5 w-full`} disabled={busy}>
          {busy
            ? "Please wait…"
            : mode === "signup"
              ? "Sign up"
              : "Sign in to Admin"}
        </button>
        <p className="mt-3 text-xs leading-relaxed text-[var(--dim)]">
          First time? Sign up with the owner email, sign in here, then claim
          the admin role on the next screen — that only works while no admin
          exists yet. After that, new admins are added by an existing admin
          in the Users section.
        </p>
      </form>
    </section>
  );
}

/* ---------- gate: signed in but not an admin ---------- */

function AdminGate({
  token,
  user,
  adminExists,
  onUserUpdated,
  onSignOut,
  onError,
}: {
  token: string;
  user: AuthUser;
  adminExists: boolean;
  onUserUpdated: (user: AuthUser) => void;
  onSignOut: () => void;
  onError: (e: unknown) => void;
}) {
  const claim = useMutation({
    mutationFn: async () => await api.claimAdmin({ token }),
    onSuccess: (r) => onUserUpdated(r.user),
    onError,
  });

  return (
    <section className="mx-auto mt-10 w-full max-w-md">
      <h1 className="text-3xl leading-tight">No admin access</h1>
      <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">
        You are signed in as{" "}
        <span className="mono font-bold text-[var(--text)]">{user.email}</span>,
        and this account does not have the admin role. Listings, deals, and
        settings are not shown here.
      </p>
      {!adminExists ? (
        <div className={`${cardCls} mt-5`}>
          <p className="font-bold">Set up the first admin</p>
          <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
            No admin account exists yet. If you are the owner of this Polaris
            OTC deployment, claim the admin role for this account now. This
            works only once — after an admin exists, roles are managed by an
            admin in the Users section.
          </p>
          <button
            type="button"
            className={`${btnPrimary} mt-4 w-full`}
            disabled={claim.isPending}
            onClick={() => claim.mutate()}
          >
            {claim.isPending ? "Claiming…" : "Claim admin role for this account"}
          </button>
        </div>
      ) : (
        <p className="mt-4 text-sm leading-relaxed text-[var(--dim)]">
          Ask the current admin to grant your account the admin role from
          Admin web → Users, then sign in again here.
        </p>
      )}
      <button
        type="button"
        onClick={onSignOut}
        className="ap-mono mt-6 text-[11px] font-bold uppercase tracking-wider underline underline-offset-4"
      >
        Sign out
      </button>
    </section>
  );
}

/* ---------- the console (admins only) ---------- */

type VerifyInput = {
  dealId: number;
  kind: "payment" | "collateral";
  decision: "approve" | "reject";
  recipient_ok: boolean;
  asset_ok: boolean;
  amount_ok: boolean;
  chain_ok: boolean;
  confirmations: number;
  note: string;
};

/* Manual on-chain verification panel for one recorded payment or
   collateral. The admin opens the tx in an explorer, checks the recipient
   against the escrow address for that chain, the asset, the amount
   against the server-computed expectation, and the chain/network, then
   attests each check plus the confirmation count. Nothing here is
   auto-verified: approval is the admin's attestation, and the server
   re-checks state, tx uniqueness and the fee breakdown before accepting. */
function VerifyPanel({
  deal: d,
  escrowEth,
  escrowSol,
  escrowSepolia,
  busy,
  onVerify,
}: {
  deal: AdminDeal;
  escrowEth: string;
  escrowSol: string;
  escrowSepolia: string;
  busy: boolean;
  onVerify: (input: VerifyInput) => void;
}) {
  const kind: "payment" | "collateral" =
    d.status === "payment_review" ? "payment" : "collateral";
  const [checks, setChecks] = useState({
    recipient: false,
    asset: false,
    amount: false,
    chain: false,
  });
  const [confirmations, setConfirmations] = useState("");
  const [note, setNote] = useState("");
  const [localErr, setLocalErr] = useState("");

  const isPayment = kind === "payment";
  const tx = isPayment ? d.payment_tx : d.collateral_tx;
  const chainKey = isPayment
    ? d.payment_chain
    : d.collateral_currency === "SOL"
      ? "solana"
      : d.payment_chain === "sepolia"
        ? "sepolia"
        : "ethereum";
  const expectedRecipient =
    chainKey === "solana"
      ? escrowSol
      : chainKey === "sepolia"
        ? escrowSepolia
        : escrowEth;
  const assetLabel = isPayment
    ? d.payment_chain === "solana"
      ? "SOL"
      : "ETH"
    : d.collateral_currency;
  const chainLabel = isPayment
    ? d.payment_chain === "sepolia"
      ? "Sepolia testnet (chain 11155111)"
      : d.payment_chain === "solana"
        ? "Solana mainnet"
        : d.payment_chain === "ethereum"
          ? "Ethereum mainnet"
          : "manual record — confirm the chain yourself in the explorer"
    : d.payment_chain === "sepolia"
      ? "Sepolia testnet (chain 11155111)"
      : chainKey === "solana"
        ? "Solana mainnet"
        : "Ethereum mainnet";
  const expectedAmount = isPayment
    ? d.total_amount > 0
      ? `${fmtNum(d.total_amount)} ${assetLabel} total (price ${fmtNum(d.payment_amount)} + fee ${fmtNum(d.fee_amount)} / ${d.fee_percent}%, server-computed)`
      : `${fmtNum(d.price)} ${d.currency} plus the platform fee (manual record — no wallet breakdown stored)`
    : `${fmtNum(d.collateral_amount)} ${d.collateral_currency}`;

  const allChecked =
    checks.recipient && checks.asset && checks.amount && checks.chain;
  const confNum = Number(confirmations);
  const canApprove = allChecked && Number.isInteger(confNum) && confNum >= 1;

  const submit = (decision: "approve" | "reject") => {
    if (decision === "approve" && !canApprove) {
      setLocalErr(
        "Tick all four checks and enter the confirmation count (at least 1) before approving.",
      );
      return;
    }
    setLocalErr("");
    onVerify({
      dealId: d.id,
      kind,
      decision,
      recipient_ok: checks.recipient,
      asset_ok: checks.asset,
      amount_ok: checks.amount,
      chain_ok: checks.chain,
      confirmations: Number.isInteger(confNum) && confNum > 0 ? confNum : 0,
      note: note.trim(),
    });
  };

  const checkRow = (
    key: keyof typeof checks,
    label: string,
    detail: string,
  ) => (
    <label
      htmlFor={`verify-${kind}-${d.id}-${key}`}
      className="flex cursor-pointer items-start gap-2 text-sm"
    >
      <input
        id={`verify-${kind}-${d.id}-${key}`}
        type="checkbox"
        className="mt-0.5 h-4 w-4 shrink-0"
        checked={checks[key]}
        onChange={(e) =>
          setChecks((c) => ({ ...c, [key]: e.target.checked }))
        }
      />
      <span>
        <span className="font-bold">{label}</span>{" "}
        <span className="text-[var(--dim)]">— {detail}</span>
      </span>
    </label>
  );

  return (
    <div className="mt-3 rounded-lg border border-[var(--amber)] bg-[var(--surface2)] p-3">
      <p className="ap-mono text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--amber)]">
        {isPayment ? "Payment" : "Collateral"} awaiting your verification
      </p>
      <div className="mono mt-2 space-y-1 text-xs break-all">
        <p>
          <span className="text-[var(--dim)]">Tx:</span> {tx || "—"}
        </p>
        <p>
          <span className="text-[var(--dim)]">Expected recipient (escrow):</span>{" "}
          {expectedRecipient || "not set in Settings"}
        </p>
        <p>
          <span className="text-[var(--dim)]">Expected amount:</span>{" "}
          {expectedAmount}
        </p>
        <p>
          <span className="text-[var(--dim)]">Expected chain:</span>{" "}
          {chainLabel}
          {isPayment && d.payer_wallet
            ? ` · paid from ${d.payer_wallet}`
            : ""}
        </p>
      </div>
      <div className="mt-3 space-y-2">
        {checkRow(
          "recipient",
          "Recipient checked",
          "the tx pays the escrow address above",
        )}
        {checkRow(
          "asset",
          "Asset checked",
          `the tx moves ${assetLabel}${isPayment ? "" : " (the collateral asset)"}`,
        )}
        {checkRow(
          "amount",
          "Amount checked",
          "the on-chain amount matches the expected amount above",
        )}
        {checkRow(
          "chain",
          "Chain checked",
          "the tx is on the expected chain/network, not a lookalike chain",
        )}
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <div>
          <label
            htmlFor={`verify-${kind}-${d.id}-confirmations`}
            className={labelCls}
          >
            Confirmations observed
          </label>
          <input
            id={`verify-${kind}-${d.id}-confirmations`}
            {...FIELDS.verifyEscrow.confirmations}
            className={`${inputCls} mono`}
            inputMode="numeric"
            value={confirmations}
            onChange={(e) => setConfirmations(e.target.value)}
            placeholder="e.g. 12"
          />
        </div>
        <div>
          <label htmlFor={`verify-${kind}-${d.id}-note`} className={labelCls}>
            Admin note (optional, required to explain a rejection)
          </label>
          <input
            id={`verify-${kind}-${d.id}-note`}
            {...FIELDS.verifyEscrow.note}
            className={inputCls}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="what you checked / why it fails"
          />
        </div>
      </div>
      {localErr && (
        <p className="mt-2 text-sm font-semibold text-[var(--red)]">
          {localErr}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className={btnPrimary}
          disabled={busy}
          onClick={() => submit("approve")}
        >
          {isPayment
            ? "Verify — mark escrow funded"
            : "Verify — mark collateral locked"}
        </button>
        <button
          type="button"
          className={btnDanger}
          disabled={busy}
          onClick={() => submit("reject")}
        >
          Reject record
        </button>
      </div>
      <p className="mt-2 text-xs text-[var(--dim)]">
        Rejecting clears the record, returns the deal to the previous step,
        and burns the tx hash so it can never be recorded again on any deal.
      </p>
    </div>
  );
}

function AdminConsole({
  token,
  user,
  onSignOut,
  onOpenDeal,
  onDone,
  onError,
}: {
  token: string;
  user: AuthUser;
  onSignOut: () => void;
  onOpenDeal: (id: number) => void;
  onDone: () => void;
  onError: (e: unknown) => void;
}) {
  const queryClient = useQueryClient();
  const [section, setSection] = useState<AdminSection>("overview");
  const [query, setQuery] = useState("");
  const [dealFilter, setDealFilter] = useState<string>("all");

  const adminState = useQuery({
    queryKey: ["admin-state"],
    queryFn: () => api.getAdminState({ token }),
    refetchInterval: 6000,
  });

  const invalidateAdmin = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin-state"] });
    onDone();
  };

  const decide = useMutation({
    mutationFn: async (input: {
      dealId: number;
      decision: "release" | "refund" | "compensate";
    }) =>
      await api.multisigDecide({
        token,
        deal_id: input.dealId,
        decision: input.decision,
      }),
    onSuccess: invalidateAdmin,
    onError,
  });

  const aiReview = useMutation({
    mutationFn: async (dealId: number) =>
      await api.aiAdminReview({ deal_id: dealId }),
    onSuccess: invalidateAdmin,
    onError,
  });

  const verify = useMutation({
    mutationFn: async (input: VerifyInput) =>
      await api.verifyEscrow({
        token,
        deal_id: input.dealId,
        kind: input.kind,
        decision: input.decision,
        recipient_ok: input.recipient_ok,
        asset_ok: input.asset_ok,
        amount_ok: input.amount_ok,
        chain_ok: input.chain_ok,
        confirmations: input.confirmations,
        note: input.note,
      }),
    onSuccess: invalidateAdmin,
    onError,
  });

  const setRole = useMutation({
    mutationFn: async (input: { userId: number; role: "user" | "admin" }) =>
      await api.setUserRole({
        token,
        user_id: input.userId,
        role: input.role,
      }),
    onSuccess: invalidateAdmin,
    onError,
  });

  if (adminState.isPending) {
    return (
      <p className="py-12 text-center text-sm text-[var(--dim)]">
        Loading admin data…
      </p>
    );
  }
  if (adminState.error || !adminState.data) {
    return (
      <div className="py-12 text-center">
        <p className="text-sm text-[var(--red)]">
          Failed to load admin data. Your session may have expired, or this
          account lost the admin role.
        </p>
        <button
          type="button"
          className={`${btnGhost} mt-3`}
          onClick={() => void adminState.refetch()}
        >
          Try again
        </button>
      </div>
    );
  }

  const data = adminState.data;
  const q = query.trim().toLowerCase();
  const matches = (...parts: (string | number)[]) =>
    !q || parts.join(" ").toLowerCase().includes(q);

  const awaitingRelease = data.deals.filter((d) => d.status === "confirmed");
  const pendingVerification = data.deals.filter(
    (d) => d.status === "payment_review" || d.status === "collateral_review",
  );
  const disputes = data.deals.filter((d) => d.status === "disputed");
  const pendingOffers = data.offers.filter((o) => o.status === "pending");
  const activeListings = data.listings.filter((l) => l.status === "active");
  const awaitingTge = data.deals.filter((d) => d.status === "awaiting_tge");
  const inSettlement = data.deals.filter(
    (d) => d.status === "settlement_window",
  );
  // AI verification queue: deals with money or a decision in play,
  // including pre-market deals waiting for TGE or in their settlement window.
  const aiQueue = data.deals.filter((d) =>
    [
      "payment_review",
      "paid_escrow",
      "collateral_review",
      "delivered",
      "confirmed",
      "disputed",
      "awaiting_tge",
      "settlement_window",
    ].includes(d.status),
  );
  const latestReview = (dealId: number) =>
    data.ai_reviews.find((r) => r.deal_id === dealId);

  const filteredDeals = data.deals.filter(
    (d) =>
      (dealFilter === "all" || d.status === dealFilter) &&
      matches(d.listing_title, d.buyer_name, d.seller_name, d.status, d.id),
  );
  const filteredListings = data.listings.filter((l) =>
    matches(l.title, l.project, l.seller_name, l.category, l.status),
  );
  const titleById = new Map(data.listings.map((l) => [l.id, l.title]));
  const filteredOffers = data.offers.filter((o) =>
    matches(o.buyer_name, o.status, titleById.get(o.listing_id) ?? "", o.price),
  );
  const filteredUsers = data.users.filter((u) =>
    matches(u.email, u.display_name, u.role),
  );

  const counts: Record<AdminSection, number | null> = {
    overview: null,
    deals: data.deals.length,
    disputes: disputes.length,
    ai: aiQueue.length,
    listings: data.listings.length,
    offers: pendingOffers.length,
    users: data.users.length,
    settings: null,
  };

  const renderDecisionButtons = (d: AdminDeal) => {
    const isPre = d.category === "premarket";
    const canRelease = d.status === "confirmed" || d.status === "disputed";
    const canRefund =
      d.status === "disputed" ||
      d.status === "paid_escrow" ||
      d.status === "delivered" ||
      (isPre &&
        (d.status === "awaiting_tge" || d.status === "settlement_window"));
    const canCompensate =
      isPre &&
      (d.status === "settlement_window" ||
        d.status === "delivered" ||
        d.status === "disputed");
    if (!canRelease && !canRefund && !canCompensate) return null;
    return (
      <div className="flex flex-wrap gap-2">
        {canRelease && (
          <button
            type="button"
            className={btnPrimary}
            disabled={decide.isPending}
            onClick={() => decide.mutate({ dealId: d.id, decision: "release" })}
          >
            {isPre ? "Release payment + collateral to seller" : "Release to seller"}
          </button>
        )}
        {canCompensate && (
          <button
            type="button"
            className={btnDanger}
            disabled={decide.isPending}
            onClick={() =>
              decide.mutate({ dealId: d.id, decision: "compensate" })
            }
          >
            Compensate buyer from collateral
          </button>
        )}
        {canRefund && (
          <button
            type="button"
            className={btnDanger}
            disabled={decide.isPending}
            onClick={() => decide.mutate({ dealId: d.id, decision: "refund" })}
          >
            {isPre ? "Refund buyer + return collateral" : "Refund the buyer"}
          </button>
        )}
      </div>
    );
  };

  const renderDealCard = (d: AdminDeal) => {
    const meta = STATUS_META[d.status];
    const review = latestReview(d.id);
    return (
      <article key={d.id} className={cardCls}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-extrabold">
              #{d.id} · {d.listing_title}
            </p>
            <p className="text-xs text-[var(--dim)]">
              buyer {d.buyer_name} · seller {d.seller_name} · created{" "}
              {fmtTime(d.created_at)}
            </p>
            <p
              className="mt-0.5 text-xs font-bold"
              style={{ color: toneColor(meta.tone) }}
            >
              {meta.label}
            </p>
            {d.dispute_reason && (
              <p className="mt-1 text-sm text-[var(--red)]">
                Dispute: {d.dispute_reason}
              </p>
            )}
            <p className="mono mt-1 text-xs break-all text-[var(--dim)]">
              payment tx: {d.payment_tx || "—"}
              {d.total_amount > 0 &&
                ` · paid ${fmtNum(d.total_amount)} ${d.payment_chain === "solana" ? "SOL" : "ETH"} (price ${fmtNum(d.payment_amount)} + fee ${fmtNum(d.fee_amount)} / ${d.fee_percent}%)${d.payment_chain === "sepolia" ? " · SEPOLIA TESTNET" : ""}`}
              {d.payment_tx &&
                ` · payment verification: ${d.payment_state === "pending" ? "PENDING" : d.payment_state === "rejected" ? "REJECTED" : `verified by ${d.payment_verified_by || "admin"} · ${d.payment_confirmations} conf`}`}
              <br />
              delivery proof: {d.delivery_proof || "—"}
              {d.category === "premarket" && (
                <>
                  <br />
                  pre-market · est. TGE {d.tge_date || "—"} · collateral{" "}
                  {fmtNum(d.collateral_amount)} {d.collateral_currency} ·{" "}
                  collateral tx: {d.collateral_tx || "not locked yet"}
                  {d.collateral_tx &&
                    ` · collateral verification: ${d.collateral_state === "pending" ? "PENDING" : d.collateral_state === "rejected" ? "REJECTED" : `verified by ${d.collateral_verified_by || "admin"} · ${d.collateral_confirmations} conf`}`}
                  {d.token_contract &&
                    ` · token contract: ${d.token_contract} · buyer receives at: ${d.buyer_receive_wallet || "—"} · delivery deadline: ${d.delivery_deadline || "—"}`}
                </>
              )}
            </p>
            {(d.status === "payment_review" ||
              d.status === "collateral_review") && (
              <VerifyPanel
                deal={d}
                escrowEth={data.escrow_eth_address}
                escrowSol={data.escrow_sol_address}
                escrowSepolia={data.escrow_sepolia_address}
                busy={verify.isPending}
                onVerify={(input) => verify.mutate(input)}
              />
            )}
            {review && (
              <p className="mt-1 text-xs text-[var(--dim)]">
                Latest AI verdict:{" "}
                <span className="font-bold text-[var(--text)]">
                  {review.body.split("\n")[0]?.replace("AI Admin verification result — ", "") ?? "reviewed"}
                </span>{" "}
                · {fmtTime(review.created_at)}
              </p>
            )}
          </div>
          <p className="mono text-lg font-extrabold">
            {fmtNum(d.price)}{" "}
            <span className="text-sm text-[var(--amber)]">{d.currency}</span>
          </p>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {renderDecisionButtons(d)}
          <button
            type="button"
            className={btnGhost}
            onClick={() => onOpenDeal(d.id)}
          >
            Open deal room
          </button>
        </div>
      </article>
    );
  };

  return (
    <div className="mt-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl leading-tight">Admin dashboard</h1>
          <p className="mt-1 max-w-xl text-sm text-[var(--dim)]">
            Signed in as admin{" "}
            <span className="mono font-bold text-[var(--text)]">{user.email}</span>.
            Release and refund decisions are recorded here; the transfer
            itself is sent manually from the multisig wallet.
          </p>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="ap-mono text-[11px] font-bold uppercase tracking-wider underline underline-offset-4"
        >
          Sign out
        </button>
      </div>

      <nav
        aria-label="Admin sections"
        className="sticky top-0 z-10 -mx-4 mt-5 border-b border-dashed border-[#b9b4a2] bg-[var(--bg)] px-4 py-3 dark:border-[var(--border)] lg:-mx-20 lg:px-20"
      >
        <div className="flex flex-wrap gap-2">
          {SECTIONS.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => setSection(s.key)}
              aria-pressed={section === s.key}
              className={`ap-mono h-10 rounded-lg px-3 text-[11px] font-bold uppercase tracking-wider transition-colors duration-300 ${
                section === s.key
                  ? "bg-[var(--panel)] text-[var(--panel-ink)]"
                  : "border border-[var(--border)] text-[var(--dim)] hover:border-[var(--text)] hover:text-[var(--text)]"
              }`}
            >
              {s.label}
              {counts[s.key] !== null && counts[s.key] !== 0
                ? ` (${counts[s.key]})`
                : ""}
            </button>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            aria-label="Search admin data"
            className={`${inputCls} max-w-xs`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search deals, listings, offers, users…"
            maxLength={80}
          />
          {section === "deals" && (
            <select
              aria-label="Filter deals by status"
              className="h-11 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-sm text-[var(--text)]"
              value={dealFilter}
              onChange={(e) => setDealFilter(e.target.value)}
            >
              <option value="all">All statuses</option>
              {Object.entries(STATUS_META).map(([key, meta]) => (
                <option key={key} value={key}>
                  {meta.label}
                </option>
              ))}
            </select>
          )}
        </div>
      </nav>

      {section === "overview" && (
        <section className="mt-6">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              { label: "Pending verification", value: pendingVerification.length, go: "deals" as AdminSection },
              { label: "Awaiting release", value: awaitingRelease.length, go: "deals" as AdminSection },
              { label: "Pre-market awaiting TGE", value: awaitingTge.length, go: "deals" as AdminSection },
              { label: "In settlement window", value: inSettlement.length, go: "deals" as AdminSection },
              { label: "Open disputes", value: disputes.length, go: "disputes" as AdminSection },
              { label: "AI queue", value: aiQueue.length, go: "ai" as AdminSection },
              { label: "Pending offers", value: pendingOffers.length, go: "offers" as AdminSection },
              { label: "Active listings", value: activeListings.length, go: "listings" as AdminSection },
              { label: "Total deals", value: data.deals.length, go: "deals" as AdminSection },
              { label: "Registered users", value: data.users.length, go: "users" as AdminSection },
              {
                label: "Platform fee",
                value: `${data.fee_percent}%`,
                go: "settings" as AdminSection,
              },
            ].map((s) => (
              <button
                key={s.label}
                type="button"
                onClick={() => setSection(s.go)}
                className={`${cardCls} text-left transition-colors hover:border-[var(--text)]`}
              >
                <p className="ap-mono text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--dim)]">
                  {s.label}
                </p>
                <p className="mono mt-1 text-3xl font-bold">{s.value}</p>
              </button>
            ))}
          </div>
          <div className={`${cardCls} mt-3`}>
            <p className="font-extrabold">Escrow settings status</p>
            <p className="mono mt-2 text-sm break-all">
              ETH escrow:{" "}
              {data.escrow_eth_address || (
                <span className="font-bold text-[var(--red)]">
                  not set — ETH checkout is disabled
                </span>
              )}
            </p>
            <p className="mono mt-1 text-sm break-all">
              SOL escrow:{" "}
              {data.escrow_sol_address || (
                <span className="font-bold text-[var(--red)]">
                  not set — SOL checkout is disabled
                </span>
              )}
            </p>
            <p className="mono mt-1 text-sm break-all">
              Sepolia testnet escrow:{" "}
              {data.escrow_sepolia_address || (
                <span className="font-bold text-[var(--red)]">
                  not set — Sepolia testnet checkout is disabled
                </span>
              )}
            </p>
            <button
              type="button"
              className={`${btnGhost} mt-3`}
              onClick={() => setSection("settings")}
            >
              Open settings
            </button>
          </div>
          {pendingVerification.length > 0 && (
            <>
              <h2 className="mt-6 text-xl">
                Pending verification — recorded is not funded
              </h2>
              <p className="mt-1 max-w-2xl text-sm text-[var(--dim)]">
                These payments and collaterals were recorded by a buyer or
                seller but do not count as escrow funded / locked until you
                check the tx on-chain (recipient, asset, amount, chain,
                confirmations) and verify them below.
              </p>
              <div className="mt-2 space-y-3">
                {pendingVerification.map(renderDealCard)}
              </div>
            </>
          )}
          {awaitingRelease.length > 0 && (
            <>
              <h2 className="mt-6 text-xl">Needs your decision</h2>
              <div className="mt-2 space-y-3">
                {awaitingRelease.map(renderDealCard)}
              </div>
            </>
          )}
          {disputes.length > 0 && (
            <>
              <h2 className="mt-6 text-xl">Open disputes</h2>
              <div className="mt-2 space-y-3">{disputes.map(renderDealCard)}</div>
            </>
          )}
        </section>
      )}

      {section === "deals" && (
        <section className="mt-6">
          <h2 className="text-xl">
            All deals ({filteredDeals.length}
            {q || dealFilter !== "all" ? ` of ${data.deals.length}` : ""})
          </h2>
          {filteredDeals.length === 0 && (
            <p className="mt-2 text-sm text-[var(--dim)]">
              No deals match the current search/filter.
            </p>
          )}
          <div className="mt-3 space-y-3">{filteredDeals.map(renderDealCard)}</div>
        </section>
      )}

      {section === "disputes" && (
        <section className="mt-6">
          <h2 className="text-xl">Open disputes ({disputes.length})</h2>
          <p className="mt-1 max-w-xl text-sm text-[var(--dim)]">
            Funds stay locked in escrow. Read the deal room chat and the AI
            verification, then decide release or refund. The transfer itself
            is sent manually from the multisig wallet.
          </p>
          {disputes.length === 0 && (
            <p className="mt-2 text-sm text-[var(--dim)]">No open disputes.</p>
          )}
          <div className="mt-3 space-y-3">{disputes.map(renderDealCard)}</div>
        </section>
      )}

      {section === "ai" && (
        <section className="mt-6">
          <h2 className="text-xl">AI verification queue ({aiQueue.length})</h2>
          <p className="mt-1 max-w-xl text-sm text-[var(--dim)]">
            Deals with funds in escrow or a decision in play. Run the AI Admin
            to post a fresh verification in the deal room — the AI only
            advises; release and refund decisions stay with you.
          </p>
          {aiQueue.length === 0 && (
            <p className="mt-2 text-sm text-[var(--dim)]">
              No deals are waiting for verification.
            </p>
          )}
          <div className="mt-3 space-y-3">
            {aiQueue.map((d) => {
              const review = latestReview(d.id);
              return (
                <article key={d.id} className={cardCls}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-extrabold">
                        #{d.id} · {d.listing_title}
                      </p>
                      <p className="text-xs text-[var(--dim)]">
                        buyer {d.buyer_name} · seller {d.seller_name} ·{" "}
                        {STATUS_META[d.status].label}
                      </p>
                      {review ? (
                        <div className="mt-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2">
                          <p className="ap-mono text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--amber)]">
                            Latest AI review · {fmtTime(review.created_at)}
                          </p>
                          <p className="mt-1 text-sm whitespace-pre-line">
                            {review.body}
                          </p>
                        </div>
                      ) : (
                        <p className="mt-2 text-sm font-semibold text-[var(--amber)]">
                          Not reviewed by the AI Admin yet.
                        </p>
                      )}
                    </div>
                    <p className="mono text-lg font-extrabold">
                      {fmtNum(d.price)}{" "}
                      <span className="text-sm text-[var(--amber)]">
                        {d.currency}
                      </span>
                    </p>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={btnPrimary}
                      disabled={aiReview.isPending}
                      onClick={() => aiReview.mutate(d.id)}
                    >
                      {aiReview.isPending
                        ? "AI Admin is verifying…"
                        : "Run AI verification"}
                    </button>
                    <button
                      type="button"
                      className={btnGhost}
                      onClick={() => onOpenDeal(d.id)}
                    >
                      Open deal room
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {section === "listings" && (
        <section className="mt-6">
          <h2 className="text-xl">
            Listings ({filteredListings.length}
            {q ? ` of ${data.listings.length}` : ""})
          </h2>
          <div className="mt-3 space-y-2">
            {filteredListings.map((l) => (
              <div
                key={l.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-[#b9b4a2] bg-[var(--surface)] px-4 py-3 dark:border-[var(--border)]"
              >
                <div className="min-w-0">
                  <p className="font-bold">
                    {l.title}{" "}
                    <span className="text-xs font-semibold text-[var(--dim)]">
                      · {CATEGORY_LABEL[l.category]} · {l.project}
                    </span>
                  </p>
                  <p className="text-xs text-[var(--dim)]">
                    seller {l.seller_name} · {fmtNum(l.amount)} {l.unit} ·{" "}
                    {l.chain || "chain not stated"} · {fmtTime(l.created_at)}
                    {l.category === "premarket" &&
                      ` · token ${l.token_symbol || "—"} · est. TGE ${l.est_tge || "—"} · collateral ${fmtNum(l.collateral_amount)} ${l.collateral_currency} · price is per token`}
                  </p>
                </div>
                <div className="text-right">
                  <p className="mono font-extrabold">
                    {fmtNum(l.price)} {l.currency}
                  </p>
                  <p className="ap-mono text-[10px] font-bold uppercase tracking-wider text-[var(--dim)]">
                    {l.status}
                  </p>
                </div>
              </div>
            ))}
            {filteredListings.length === 0 && (
              <p className="text-sm text-[var(--dim)]">
                No listings match the search.
              </p>
            )}
          </div>
        </section>
      )}

      {section === "offers" && (
        <section className="mt-6">
          <h2 className="text-xl">
            Offers ({filteredOffers.length}
            {q ? ` of ${data.offers.length}` : ""}) · {pendingOffers.length}{" "}
            pending
          </h2>
          <div className="mt-3 space-y-2">
            {filteredOffers.map((o) => (
              <div
                key={o.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-[#b9b4a2] bg-[var(--surface)] px-4 py-3 dark:border-[var(--border)]"
              >
                <div className="min-w-0">
                  <p className="font-bold">
                    {titleById.get(o.listing_id) ?? `Listing #${o.listing_id}`}
                  </p>
                  <p className="text-xs text-[var(--dim)]">
                    from buyer {o.buyer_name} · {fmtTime(o.created_at)}
                    {o.message ? ` · “${o.message}”` : ""}
                  </p>
                </div>
                <div className="text-right">
                  <p className="mono font-extrabold">{fmtNum(o.price)}</p>
                  <p
                    className="ap-mono text-[10px] font-bold uppercase tracking-wider"
                    style={{
                      color:
                        o.status === "pending"
                          ? "var(--amber)"
                          : o.status === "accepted"
                            ? "var(--green)"
                            : "var(--dim)",
                    }}
                  >
                    {o.status}
                  </p>
                </div>
              </div>
            ))}
            {filteredOffers.length === 0 && (
              <p className="text-sm text-[var(--dim)]">
                No offers match the search.
              </p>
            )}
          </div>
        </section>
      )}

      {section === "users" && (
        <section className="mt-6">
          <h2 className="text-xl">
            Registered users ({filteredUsers.length}
            {q ? ` of ${data.users.length}` : ""})
          </h2>
          <p className="mt-1 max-w-xl text-sm text-[var(--dim)]">
            Email accounts only — guests and wallet-only users have no
            account row. Grant the admin role only to people who should
            control escrow decisions; every sensitive admin action checks
            this role on the server.
          </p>
          <div className="mt-3 space-y-2">
            {filteredUsers.map((u) => (
              <div
                key={u.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-[#b9b4a2] bg-[var(--surface)] px-4 py-3 dark:border-[var(--border)]"
              >
                <div className="min-w-0">
                  <p className="font-bold">
                    {u.display_name}{" "}
                    {u.email === user.email && (
                      <span className="text-xs font-semibold text-[var(--dim)]">
                        (you)
                      </span>
                    )}
                  </p>
                  <p className="mono text-xs break-all text-[var(--dim)]">
                    {u.email} · joined {fmtTime(u.created_at)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className="ap-mono rounded px-2 py-1 text-[10px] font-bold uppercase tracking-wider"
                    style={{
                      background:
                        u.role === "admin"
                          ? "var(--panel)"
                          : "var(--surface2)",
                      color:
                        u.role === "admin"
                          ? "var(--panel-ink)"
                          : "var(--dim)",
                    }}
                  >
                    {u.role}
                  </span>
                  {u.role === "admin" ? (
                    <button
                      type="button"
                      className={btnGhost}
                      disabled={setRole.isPending || u.email === user.email}
                      title={
                        u.email === user.email
                          ? "You cannot remove your own admin role"
                          : undefined
                      }
                      onClick={() =>
                        setRole.mutate({ userId: u.id, role: "user" })
                      }
                    >
                      Remove admin
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={btnGhost}
                      disabled={setRole.isPending}
                      onClick={() =>
                        setRole.mutate({ userId: u.id, role: "admin" })
                      }
                    >
                      Make admin
                    </button>
                  )}
                </div>
              </div>
            ))}
            {filteredUsers.length === 0 && (
              <p className="text-sm text-[var(--dim)]">
                No users match the search.
              </p>
            )}
          </div>
        </section>
      )}

      {section === "settings" && (
        <AdminSettings
          token={token}
          ethAddress={data.escrow_eth_address}
          solAddress={data.escrow_sol_address}
          sepoliaAddress={data.escrow_sepolia_address}
          feePercent={data.fee_percent}
          onDone={invalidateAdmin}
          onError={onError}
        />
      )}
    </div>
  );
}

/* ---------- settings: escrow addresses + fee (admin only) ---------- */

function AdminSettings({
  token,
  ethAddress,
  solAddress,
  sepoliaAddress,
  feePercent,
  onDone,
  onError,
}: {
  token: string;
  ethAddress: string;
  solAddress: string;
  sepoliaAddress: string;
  feePercent: number;
  onDone: () => void;
  onError: (e: unknown) => void;
}) {
  const [eth, setEth] = useState(ethAddress);
  const [sol, setSol] = useState(solAddress);
  const [sepolia, setSepolia] = useState(sepoliaAddress);
  const [fee, setFee] = useState(String(feePercent));
  const [saved, setSaved] = useState(false);
  useEffect(() => setEth(ethAddress), [ethAddress]);
  useEffect(() => setSol(solAddress), [solAddress]);
  useEffect(() => setSepolia(sepoliaAddress), [sepoliaAddress]);
  useEffect(() => setFee(String(feePercent)), [feePercent]);

  const save = useMutation({
    mutationFn: async () =>
      await api.setEscrowSettings({
        token,
        eth_address: eth.trim(),
        sol_address: sol.trim(),
        sepolia_address: sepolia.trim(),
        fee_percent: Number(fee) || 0,
      }),
    onSuccess: () => {
      setSaved(true);
      onDone();
    },
    onError,
  });

  return (
    <section className="mt-6">
      <h2 className="text-xl">Escrow &amp; fee settings</h2>
      <p className="mt-1 max-w-xl text-sm text-[var(--dim)]">
        One escrow address per chain — buyers pay to these at checkout. An
        empty address disables that chain; there is no fallback or sample
        address. Changes apply to new checkouts immediately.
      </p>
      <form
        className={`${cardCls} mt-4`}
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          setSaved(false);
          save.mutate();
        }}
      >
        <div>
          <label htmlFor="admin-escrow-eth" className={labelCls}>
            ETH escrow address — Ethereum mainnet
          </label>
          <input
            id="admin-escrow-eth"
            {...FIELDS.setEscrowSettings.eth_address}
            className={`${inputCls} mono`}
            value={eth}
            onChange={(e) => setEth(e.target.value)}
            placeholder="0x… multisig escrow wallet address (EVM)"
          />
        </div>
        <div className="mt-4">
          <label htmlFor="admin-escrow-sol" className={labelCls}>
            SOL escrow address — Solana mainnet
          </label>
          <input
            id="admin-escrow-sol"
            {...FIELDS.setEscrowSettings.sol_address}
            className={`${inputCls} mono`}
            value={sol}
            onChange={(e) => setSol(e.target.value)}
            placeholder="multisig escrow wallet address (Solana)"
          />
        </div>
        <div className="mt-4 rounded-lg border border-dashed border-[var(--accent)] p-3">
          <label htmlFor="admin-escrow-sepolia" className={labelCls}>
            ETH escrow address — Sepolia testnet (chain 11155111)
          </label>
          <input
            id="admin-escrow-sepolia"
            {...FIELDS.setEscrowSettings.sepolia_address}
            className={`${inputCls} mono`}
            value={sepolia}
            onChange={(e) => setSepolia(e.target.value)}
            placeholder="0x… escrow wallet address on Sepolia (testnet only)"
          />
          <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">
            Testnet only — this address receives Sepolia test ETH when a
            buyer picks “Sepolia testnet” at checkout to try the flow.
            It is fully separate from the mainnet escrow above: Sepolia
            checkout stays disabled while this is empty, and testnet
            payments are recorded and labelled as testnet, never mixed
            with mainnet deals. Use a throwaway testnet wallet address,
            not a wallet that holds real funds.
          </p>
        </div>
        <div className="mt-4">
          <label htmlFor="admin-fee" className={labelCls}>
            Platform fee (% of price, added to the buyer total)
          </label>
          <input
            id="admin-fee"
            {...FIELDS.setEscrowSettings.fee_percent}
            className={`${inputCls} mono`}
            value={fee}
            onChange={(e) => setFee(e.target.value)}
            placeholder="e.g. 2"
            inputMode="decimal"
          />
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="submit" className={btnPrimary} disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Save settings"}
          </button>
          {saved && !save.isPending && (
            <p className="text-sm font-semibold text-[var(--green)]">
              Saved — the checkout now uses these values.
            </p>
          )}
        </div>
      </form>
    </section>
  );
}
