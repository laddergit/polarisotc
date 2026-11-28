import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import { Landing } from "./Landing";
import { AdminView } from "./Admin";
import logoUrl from "./assets/polaris-logo.png";
import {
connectEvm as walletConnectEvm,
connectSolana as walletConnectSol,
explorerTxUrl,
sendEthPayment,
sendSolPayment,
shortAddr,
simulateEthPayment,
simulateSolPayment,
type EthNetwork,
type PayChain,
} from "./wallet";

const FIELDS = actionFields<typeof Actions>();

type State = ApiResponse<typeof api, "getState">;
type Listing = State["listings"][number];
type Offer = State["offers"][number];
type Deal = State["deals"][number];
type Room = ApiResponse<typeof api, "getDealRoom">;
type DealStatus = Deal["status"];
type Category = Listing["category"];

export interface WalletProps {
  evmAddress: string;
  solAddress: string;
  connectEvm: (network?: EthNetwork) => Promise<string>;
  connectSol: () => Promise<string>;
}

// Menghitung rincian checkout dalam aset pembayaran (ETH atau SOL).
// Bila mata uang listing berbeda dari aset pembayaran, konversi memakai kurs
// kesepakatan yang diisi buyer (rate = nilai 1 aset pembayaran dalam mata
// uang listing) — aplikasi tidak mengarang kurs pasar.
export function computeAmounts(
  price: number,
  currency: string,
  chain: PayChain,
  feePercent: number,
  rate: number,
): {
  asset: "ETH" | "SOL";
  sameAsset: boolean;
  paymentAmount: number;
  feeAmount: number;
  total: number;
} {
  const asset = chain === "ethereum" ? "ETH" : "SOL";
  const sameAsset = currency === asset;
  const paymentAmount = sameAsset
    ? price
    : rate > 0
      ? Math.round((price / rate) * 1e8) / 1e8
      : 0;
  const feeAmount = Math.round(paymentAmount * feePercent * 1e6) / 1e8;
  const total = Math.round((paymentAmount + feeAmount) * 1e8) / 1e8;
  return { asset, sameAsset, paymentAmount, feeAmount, total };
}

export const CATEGORY_LABEL: Record<Category, string> = {
  points: "Points Airdrop",
  whitelist: "Whitelist",
  nft: "NFT",
  premarket: "Pre-Market",
};

export const STATUS_META: Record<
  DealStatus,
  { label: string; step: number; tone: "dim" | "amber" | "green" | "red" }
> = {
  awaiting_payment: { label: "Awaiting payment", step: 0, tone: "amber" },
  payment_review: {
    label: "Payment recorded — pending admin verification",
    step: 1,
    tone: "amber",
  },
  paid_escrow: { label: "Escrow funded — funds held", step: 1, tone: "amber" },
  collateral_review: {
    label: "Collateral recorded — pending admin verification",
    step: 1,
    tone: "amber",
  },
  delivered: { label: "Asset delivered by seller", step: 2, tone: "amber" },
  confirmed: { label: "Awaiting multisig approval", step: 3, tone: "amber" },
  disputed: { label: "Dispute open", step: 2, tone: "red" },
  released: { label: "Completed — funds released", step: 4, tone: "green" },
  refunded: { label: "Closed — funds refunded", step: 4, tone: "dim" },
  cancelled: { label: "Cancelled", step: 4, tone: "dim" },
  awaiting_tge: {
    label: "Awaiting TGE — payment + collateral locked",
    step: 2,
    tone: "amber",
  },
  settlement_window: {
    label: "Settlement window — seller delivers the token",
    step: 2,
    tone: "amber",
  },
  compensated: {
    label: "Closed — buyer compensated from collateral",
    step: 4,
    tone: "red",
  },
};

const STEPS = [
  "Deal created",
  "Funds enter escrow",
  "Asset delivered",
  "Buyer confirms",
  "Multisig release",
];

// Pre-market deals follow a longer settlement flow than spot OTC deals.
const PREMARKET_STEPS = [
  "Deal created",
  "Payment in escrow",
  "Collateral locked · awaiting TGE",
  "Token delivered at settlement",
  "Multisig release",
];

export function stepsFor(
  category: Category,
  status: DealStatus,
): { steps: string[]; step: number } {
  if (category !== "premarket") {
    return { steps: STEPS, step: STATUS_META[status].step };
  }
  const step =
    status === "awaiting_payment"
      ? 0
      : status === "payment_review" || status === "paid_escrow"
        ? 1
        : status === "collateral_review" ||
            status === "awaiting_tge" ||
            status === "settlement_window"
          ? 2
          : status === "delivered" || status === "confirmed"
            ? 3
            : 4;
  return { steps: PREMARKET_STEPS, step };
}

// Collateral coverage for a pre-market deal/listing: how much of the deal
// total the seller's collateral covers. Only computed as a percentage when
// the collateral is in the same asset as the deal total — across assets
// the app shows both amounts without inventing an exchange rate.
export function collateralCoverage(
  collateralAmount: number,
  collateralCurrency: string,
  total: number,
  currency: string,
): string {
  if (!(collateralAmount > 0)) return "no collateral";
  if (collateralCurrency === currency && total > 0) {
    const pct = Math.round((collateralAmount / total) * 1000) / 10;
    return `covers ${fmtNum(pct)}% of the deal total`;
  }
  return `deal total is in ${currency} — coverage across assets is judged by the admin at verification`;
}

export function fmtNum(n: number): string {
  return n.toLocaleString("en-US", { maximumFractionDigits: 6 });
}

export function fmtTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString("en-US", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// Unmistakable marker for Sepolia testnet money movement — testnet deals
// must never read as mainnet deals anywhere they appear.
export function TestnetBadge() {
  return (
    <span className="ap-mono inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--accent-ink)]">
      <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent-ink)]" />
      Sepolia testnet
    </span>
  );
}

export function toneColor(tone: "dim" | "amber" | "green" | "red"): string {
  if (tone === "amber") return "var(--amber)";
  if (tone === "green") return "var(--green)";
  if (tone === "red") return "var(--red)";
  return "var(--dim)";
}

/* Reference design language in the app: 8px radius, hairline borders,
   48px Space Mono uppercase buttons, near-black primary with orange dot. */
export const inputCls =
  "w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-sm text-[var(--text)] outline-none transition-colors duration-200 placeholder:text-[var(--dim)] focus:border-[var(--text)]";
export const labelCls =
  "ap-mono block text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--dim)] mb-1.5";
export const btnPrimary =
  "btn-dot ap-mono inline-flex h-12 items-center justify-center gap-2 rounded-lg bg-[var(--panel)] px-5 text-xs font-bold uppercase tracking-wider text-[var(--panel-ink)] shadow-[0_10px_24px_rgba(35,35,35,0.16)] transition-all duration-300 hover:scale-[1.02] active:scale-[0.99] disabled:opacity-50 disabled:hover:scale-100 disabled:active:scale-100";
export const btnGhost =
  "ap-mono inline-flex h-12 items-center justify-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 text-xs font-bold uppercase tracking-wider text-[var(--text)] transition-colors duration-300 hover:border-[var(--text)] disabled:opacity-50";
export const btnDanger =
  "ap-mono inline-flex h-12 items-center justify-center gap-2 rounded-lg border border-[var(--red)] px-4 text-xs font-bold uppercase tracking-wider text-[var(--red)] transition-colors duration-300 hover:bg-[var(--red)] hover:text-[var(--surface)] disabled:opacity-50 disabled:hover:bg-transparent disabled:hover:text-[var(--red)]";
export const cardCls =
  "rounded-lg border border-dashed border-[#b9b4a2] bg-[var(--surface)] p-4 shadow-[0_1px_3px_rgba(35,35,35,0.06)] dark:border-[var(--border)] sm:p-5";

export type AuthUser = {
  email: string;
  display_name: string;
  is_admin: boolean;
};

export function App() {
  const queryClient = useQueryClient();
  const [view, setView] = useState<"landing" | "app" | "admin">("landing");
  const [tab, setTab] = useState<"pasar" | "deal">("pasar");
  const [name, setName] = useState<string>(
    () => localStorage.getItem("otc-name") ?? "",
  );
  const [openDealId, setOpenDealId] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const [evmAddress, setEvmAddress] = useState("");
  const [solAddress, setSolAddress] = useState("");
  // Auth session: an email account (server session token), a connected
  // wallet, or an explicit guest choice. Nothing is faked — Google / X
  // stay "setup required" until real OAuth credentials exist server-side.
  const [authToken, setAuthToken] = useState<string>(
    () => localStorage.getItem("otc-session") ?? "",
  );
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [walletSignedIn, setWalletSignedIn] = useState(false);
  const [guest, setGuest] = useState<boolean>(
    () => localStorage.getItem("otc-guest") === "1",
  );
  const [providers, setProviders] = useState({ google: false, x: false });
  const [adminExists, setAdminExists] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const s = await api.getAuthState({ token: authToken });
        if (cancelled) return;
        setProviders({ google: s.google_configured, x: s.x_configured });
        setAdminExists(s.admin_exists);
        if (s.user) {
          setAuthUser(s.user);
          setName(s.user.display_name);
          localStorage.setItem("otc-name", s.user.display_name);
        } else if (authToken) {
          localStorage.removeItem("otc-session");
          setAuthToken("");
        }
      } catch {
        // Auth state is best-effort on load; the gate simply stays up.
      } finally {
        if (!cancelled) setAuthChecked(true);
      }
    })();
    return () => {
      cancelled = true;
    };
    // Runs once on mount to restore a stored session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const signedIn = authUser !== null || walletSignedIn || guest;

  const handleEmailAuth = (token: string, user: AuthUser) => {
    localStorage.setItem("otc-session", token);
    localStorage.removeItem("otc-guest");
    setAuthToken(token);
    setAuthUser(user);
    setGuest(false);
    setName(user.display_name);
    localStorage.setItem("otc-name", user.display_name);
  };

  const handleSignOut = () => {
    if (authToken) {
      void api.signOut({ token: authToken }).catch(() => undefined);
    }
    localStorage.removeItem("otc-session");
    localStorage.removeItem("otc-guest");
    setAuthToken("");
    setAuthUser(null);
    setWalletSignedIn(false);
    setGuest(false);
  };

  const wallet: WalletProps = {
    evmAddress,
    solAddress,
    connectEvm: async (network: EthNetwork = "mainnet") => {
      const addr = await walletConnectEvm(network);
      setEvmAddress(addr);
      return addr;
    },
    connectSol: async () => {
      const addr = await walletConnectSol();
      setSolAddress(addr);
      return addr;
    },
  };

  const state = useQuery({
    queryKey: ["state"],
    queryFn: () => api.getState({}),
    refetchInterval: 6000,
  });

  const showError = (e: unknown) => {
    setNotice(e instanceof Error ? e.message : "Something went wrong. Please try again.");
  };

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["state"] });
    void queryClient.invalidateQueries({ queryKey: ["room"] });
  };

  const openDeal = (id: number) => {
    setOpenDealId(id);
    setTab("deal");
  };

  if (view === "landing") {
    return (
      <div className="min-h-screen">
        <SafeAreaTopScrim backgroundColor="#121210" />
        <Landing
          onOpenApp={() => {
            setView("app");
            window.scrollTo({ top: 0 });
          }}
          onOpenAdmin={() => {
            setView("admin");
            window.scrollTo({ top: 0 });
          }}
        />
      </div>
    );
  }

  if (view === "admin") {
    return (
      <div className="ap min-h-screen bg-[var(--bg)] text-[var(--text)]">
        <SafeAreaTopScrim backgroundColor="var(--bg)" />
        <AdminView
          token={authToken}
          user={authUser}
          adminExists={adminExists}
          onEmailAuth={handleEmailAuth}
          onUserUpdated={(u) => {
            setAuthUser(u);
            if (u.is_admin) setAdminExists(true);
          }}
          onSignOut={handleSignOut}
          onBackToApp={() => {
            setView("app");
            window.scrollTo({ top: 0 });
          }}
          onBackToLanding={() => {
            setView("landing");
            window.scrollTo({ top: 0 });
          }}
          onOpenDeal={(id) => {
            setOpenDealId(id);
            setTab("deal");
            setView("app");
            window.scrollTo({ top: 0 });
          }}
          onDone={invalidate}
          onError={showError}
        />
        {notice && (
          <div
            role="alert"
            className="mx-auto mb-6 w-full max-w-3xl rounded-lg border border-[var(--red)] px-4 py-3 text-sm text-[var(--red)]"
          >
            {notice}
            <button
              type="button"
              className="ml-3 font-bold underline"
              onClick={() => setNotice("")}
            >
              Close
            </button>
          </div>
        )}
      </div>
    );
  }

  if (!signedIn) {
    return (
      <div className="ap min-h-screen bg-[var(--bg)] text-[var(--text)]">
        <SafeAreaTopScrim backgroundColor="var(--bg)" />
        <AuthScreen
          providers={providers}
          ready={authChecked}
          wallet={wallet}
          onEmailAuth={handleEmailAuth}
          onWalletAuth={() => setWalletSignedIn(true)}
          onGuest={() => {
            localStorage.setItem("otc-guest", "1");
            setGuest(true);
          }}
          onBack={() => {
            setView("landing");
            window.scrollTo({ top: 0 });
          }}
          onError={showError}
        />
        {notice && (
          <div
            role="alert"
            className="mx-auto mb-6 w-full max-w-md rounded-lg border border-[var(--red)] px-4 py-3 text-sm text-[var(--red)]"
          >
            {notice}
            <button
              type="button"
              className="ml-3 font-bold underline"
              onClick={() => setNotice("")}
            >
              Close
            </button>
          </div>
        )}
        <AiHelp page="Sign in / Sign up screen" dealId={null} />
      </div>
    );
  }

  const sessionLabel = authUser
    ? `Signed in · ${authUser.email}`
    : walletSignedIn
      ? `Wallet · ${shortAddr(evmAddress || solAddress)}`
      : "Guest";

  const myActiveDeals = state.data
    ? state.data.deals.filter(
        (d) =>
          name !== "" &&
          (d.buyer_name === name || d.seller_name === name) &&
          !["released", "refunded", "cancelled"].includes(d.status),
      ).length
    : 0;

  return (
    <div className="ap min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto w-full max-w-5xl px-4 pb-16 sm:px-6">
        <AppNavbar
          tab={tab}
          onTab={setTab}
          wallet={wallet}
          sessionLabel={sessionLabel}
          isAdmin={authUser?.is_admin === true}
          dealCount={myActiveDeals}
          onAdmin={() => {
            setView("admin");
            window.scrollTo({ top: 0 });
          }}
          onSignOut={handleSignOut}
          onLanding={() => {
            setView("landing");
            window.scrollTo({ top: 0 });
          }}
          onError={showError}
        />
        <IdentityBar
          name={name}
          locked={authUser !== null}
          onSave={(n) => {
            setName(n);
            localStorage.setItem("otc-name", n);
          }}
        />

        <WalletBar wallet={wallet} onError={showError} />

        {notice && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-[var(--red)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--red)]"
          >
            {notice}
            <button
              type="button"
              className="ml-3 font-bold underline"
              onClick={() => setNotice("")}
            >
              Close
            </button>
          </div>
        )}

        {state.isPending && (
          <p className="py-10 text-center text-sm text-[var(--dim)]">
            Loading the market…
          </p>
        )}
        {state.error && (
          <div className="py-10 text-center">
            <p className="text-sm text-[var(--red)]">
              Failed to load market data.
            </p>
            <button
              type="button"
              className={`${btnGhost} mt-3`}
              onClick={() => void state.refetch()}
            >
              Try again
            </button>
          </div>
        )}

        {state.data && tab === "pasar" && (
          <MarketTab
            data={state.data}
            name={name}
            token={authToken}
            wallet={wallet}
            onError={showError}
            onDone={invalidate}
            onOpenDeal={openDeal}
          />
        )}
        {state.data && tab === "deal" && (
          <DealsTab
            data={state.data}
            name={name}
            token={authToken}
            wallet={wallet}
            openDealId={openDealId}
            onOpenDeal={setOpenDealId}
            onError={showError}
            onDone={invalidate}
          />
        )}
      </main>
      <AiHelp
        page={
          openDealId
            ? `Deal room #${openDealId}`
            : tab === "pasar"
              ? "OTC Market tab"
              : "My Deals tab"
        }
        dealId={openDealId}
      />
    </div>
  );
}

/* Wallet-first floating pill navbar for the app: dark panel in a dotted
   frame (same voice as the landing pill) carrying the Polaris logo, the
   app menu as a segmented control with a clear active state, and the
   payment-wallet status as the most prominent element on the right —
   one tap opens the per-chain connect panel. Account actions (Admin
   web, Landing, Sign out) live in the Menu dropdown so the pill stays
   tidy on a phone. */
function AppNavbar({
  tab,
  onTab,
  wallet,
  sessionLabel,
  isAdmin,
  dealCount,
  onAdmin,
  onSignOut,
  onLanding,
  onError,
}: {
  tab: "pasar" | "deal";
  onTab: (t: "pasar" | "deal") => void;
  wallet: WalletProps;
  sessionLabel: string;
  isAdmin: boolean;
  dealCount: number;
  onAdmin: () => void;
  onSignOut: () => void;
  onLanding: () => void;
  onError: (e: unknown) => void;
}) {
  const [panel, setPanel] = useState<"wallet" | "menu" | null>(null);
  const [busy, setBusy] = useState<"evm" | "sol" | "">("");

  const connect = async (kind: "evm" | "sol") => {
    setBusy(kind);
    try {
      if (kind === "evm") await wallet.connectEvm();
      else await wallet.connectSol();
    } catch (e) {
      onError(e);
    } finally {
      setBusy("");
    }
  };

  const anyWallet = wallet.evmAddress !== "" || wallet.solAddress !== "";
  const walletLabel = !anyWallet
    ? "Connect wallet"
    : wallet.evmAddress && wallet.solAddress
      ? "ETH · SOL"
      : shortAddr(wallet.evmAddress || wallet.solAddress);

  const tabs = [
    ["pasar", "OTC Market", 0],
    ["deal", "My Deals", dealCount],
  ] as const;

  const tabBtn = (key: "pasar" | "deal", label: string, count: number) => (
    <button
      key={key}
      type="button"
      onClick={() => onTab(key)}
      aria-pressed={tab === key}
      className={`ap-mono flex h-9 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-[11px] font-bold uppercase tracking-wider transition-all duration-300 ${
        tab === key
          ? "bg-[var(--panel-ink)] text-[var(--panel)] shadow-[0_4px_14px_rgba(0,0,0,0.25)]"
          : "text-[color-mix(in_srgb,var(--panel-ink)_60%,transparent)] hover:bg-[color-mix(in_srgb,var(--panel-ink)_10%,transparent)] hover:text-[var(--panel-ink)]"
      }`}
    >
      {tab === key && (
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
      )}
      {label}
      {count > 0 && (
        <span
          className={`mono rounded-full px-1.5 py-px text-[10px] font-bold leading-none ${
            tab === key
              ? "bg-[var(--accent)] text-[#232323]"
              : "bg-[color-mix(in_srgb,var(--panel-ink)_16%,transparent)] text-[var(--panel-ink)]"
          }`}
        >
          {count}
        </span>
      )}
    </button>
  );

  const chainRow = (
    kind: "evm" | "sol",
    label: string,
    sub: string,
    address: string,
  ) => (
    <div className="flex items-center gap-3 px-4 py-3">
      <span
        className={`h-2 w-2 shrink-0 rounded-full ${address ? "bg-[var(--green)]" : "bg-[var(--border)]"}`}
      />
      <div className="min-w-0 flex-1">
        <p className="ap-mono text-[11px] font-bold uppercase tracking-wider text-[var(--text)]">
          {label}
        </p>
        <p className="mono truncate text-xs text-[var(--dim)]">
          {address ? shortAddr(address) : sub}
        </p>
      </div>
      {address ? (
        <span className="ap-mono text-[10px] font-bold uppercase tracking-wider text-[var(--green)]">
          Connected
        </span>
      ) : (
        <button
          type="button"
          disabled={busy !== ""}
          onClick={() => void connect(kind)}
          className="ap-mono inline-flex h-9 shrink-0 items-center rounded-full bg-[var(--panel)] px-3.5 text-[11px] font-bold uppercase tracking-wider text-[var(--panel-ink)] transition-transform duration-300 hover:scale-[1.03] disabled:opacity-50 disabled:hover:scale-100"
        >
          {busy === kind ? "Connecting…" : "Connect"}
        </button>
      )}
    </div>
  );

  const menuRow = (label: string, action: () => void, danger = false) => (
    <button
      type="button"
      onClick={() => {
        setPanel(null);
        action();
      }}
      className={`ap-mono flex h-11 w-full items-center px-4 text-left text-[11px] font-bold uppercase tracking-wider transition-colors duration-200 hover:bg-[var(--surface2)] ${
        danger ? "text-[var(--red)]" : "text-[var(--text)]"
      }`}
    >
      {label}
    </button>
  );

  return (
    <header className="sticky top-3 z-30 pt-3">
      <div className="rounded-[18px] border border-dotted border-[#7a776a] p-[3px]">
        <div className="relative rounded-[15px] bg-[var(--panel)] text-[var(--panel-ink)] shadow-[0_18px_50px_rgba(35,35,35,0.30)]">
          <div className="flex items-center gap-2 px-3 py-2">
            <img
              src={logoUrl}
              alt="Polaris OTC logo"
              className="h-8 w-8 shrink-0 rounded-full bg-[#fcfcfc]"
            />
            <span className="ap-mono hidden text-[13px] font-bold tracking-[0.18em] min-[420px]:block">
              POLARIS OTC
            </span>
            <nav
              aria-label="Main navigation"
              className="ml-2 hidden items-center gap-1 rounded-full bg-[color-mix(in_srgb,var(--panel-ink)_9%,transparent)] p-1 sm:flex"
            >
              {tabs.map(([key, label, count]) => tabBtn(key, label, count))}
            </nav>
            <div className="ml-auto flex shrink-0 items-center gap-2">
              <button
                type="button"
                aria-expanded={panel === "wallet"}
                aria-haspopup="true"
                onClick={() =>
                  setPanel(panel === "wallet" ? null : "wallet")
                }
                className={`ap-mono flex h-10 items-center gap-2 rounded-full px-4 text-[11px] font-bold uppercase tracking-wider transition-all duration-300 ${
                  anyWallet
                    ? "border border-[color-mix(in_srgb,var(--panel-ink)_30%,transparent)] text-[var(--panel-ink)] hover:bg-[color-mix(in_srgb,var(--panel-ink)_10%,transparent)]"
                    : "bg-[var(--accent)] text-[#232323] shadow-[0_8px_20px_rgba(255,145,0,0.35)] hover:scale-[1.03]"
                }`}
              >
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${anyWallet ? "bg-[var(--green)]" : "bg-[#232323]"}`}
                />
                <span className={anyWallet ? "mono normal-case tracking-normal" : ""}>
                  {walletLabel}
                </span>
              </button>
              <button
                type="button"
                aria-expanded={panel === "menu"}
                aria-haspopup="true"
                onClick={() => setPanel(panel === "menu" ? null : "menu")}
                className="ap-mono flex h-10 items-center rounded-full border border-[color-mix(in_srgb,var(--panel-ink)_30%,transparent)] px-3.5 text-[11px] font-bold uppercase tracking-wider text-[var(--panel-ink)] transition-colors duration-300 hover:bg-[color-mix(in_srgb,var(--panel-ink)_10%,transparent)]"
              >
                Menu
              </button>
            </div>
          </div>
          <nav
            aria-label="Main navigation, compact"
            className="flex gap-1 px-3 pb-2.5 sm:hidden"
          >
            <div className="flex w-full gap-1 rounded-full bg-[color-mix(in_srgb,var(--panel-ink)_9%,transparent)] p-1">
              {tabs.map(([key, label, count]) => tabBtn(key, label, count))}
            </div>
          </nav>

          {panel && (
            <button
              type="button"
              aria-label="Close panel"
              className="fixed inset-0 z-30 cursor-default bg-transparent"
              onClick={() => setPanel(null)}
            />
          )}
          {panel === "wallet" && (
            <div className="absolute right-2 top-[calc(100%+10px)] z-40 w-[min(92vw,340px)] overflow-hidden rounded-xl border border-dashed border-[#b9b4a2] bg-[var(--surface)] text-[var(--text)] shadow-[0_24px_60px_rgba(35,35,35,0.28)] dark:border-[var(--border)]">
              <p className="ap-mono border-b border-dashed border-[#b9b4a2] px-4 py-3 text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--dim)] dark:border-[var(--border)]">
                Payment wallet — ETH / SOL
              </p>
              <div className="divide-y divide-dashed divide-[var(--border)]">
                {chainRow("evm", "Ethereum", "Not connected", wallet.evmAddress)}
                {chainRow("sol", "Solana", "Not connected", wallet.solAddress)}
              </div>
              <p className="px-4 pb-3 pt-1 text-xs leading-relaxed text-[var(--dim)]">
                Needed only when you pay at checkout. ETH on Ethereum, SOL
                on Solana.
              </p>
            </div>
          )}
          {panel === "menu" && (
            <div className="absolute right-2 top-[calc(100%+10px)] z-40 w-[min(92vw,264px)] overflow-hidden rounded-xl border border-dashed border-[#b9b4a2] bg-[var(--surface)] py-1.5 text-[var(--text)] shadow-[0_24px_60px_rgba(35,35,35,0.28)] dark:border-[var(--border)]">
              <p className="ap-mono flex items-center gap-2 px-4 pb-1 pt-2 text-[10px] uppercase tracking-[0.16em] text-[var(--dim)]">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
                <span className="truncate">{sessionLabel}</span>
              </p>
              <div className="my-1 border-t border-dashed border-[var(--border)]" />
              {isAdmin && menuRow("Admin web", onAdmin)}
              {menuRow("Landing page", onLanding)}
              {menuRow("Sign out", onSignOut, true)}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

function AuthScreen({
  providers,
  ready,
  wallet,
  onEmailAuth,
  onWalletAuth,
  onGuest,
  onBack,
  onError,
}: {
  providers: { google: boolean; x: boolean };
  ready: boolean;
  wallet: WalletProps;
  onEmailAuth: (token: string, user: AuthUser) => void;
  onWalletAuth: () => void;
  onGuest: () => void;
  onBack: () => void;
  onError: (e: unknown) => void;
}) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [formError, setFormError] = useState("");
  const [walletBusy, setWalletBusy] = useState("");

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
        setFormError("Enter a display name — it is your name in deals.");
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

  const connectWallet = async (kind: "evm" | "sol") => {
    setWalletBusy(kind);
    try {
      if (kind === "evm") await wallet.connectEvm();
      else await wallet.connectSol();
      onWalletAuth();
    } catch (e) {
      onError(e);
    } finally {
      setWalletBusy("");
    }
  };

  const providerBtn =
    "ap-mono flex h-12 w-full items-center justify-center gap-2 rounded-lg border border-[var(--border)] px-4 text-xs font-bold uppercase tracking-wider disabled:opacity-60";

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col px-4 py-6">
      <div className="rounded-[18px] border border-dotted border-[#7a776a] p-[3px]">
        <div className="flex items-center gap-2.5 rounded-[15px] bg-[var(--panel)] px-3 py-2 text-[var(--panel-ink)] shadow-[0_18px_50px_rgba(35,35,35,0.30)]">
          <img
            src={logoUrl}
            alt="Polaris OTC logo"
            className="h-8 w-8 shrink-0 rounded-full bg-[#fcfcfc]"
          />
          <span className="ap-mono text-[13px] font-bold tracking-[0.18em]">
            POLARIS OTC
          </span>
          <button
            type="button"
            onClick={onBack}
            className="ap-mono ml-auto flex h-9 shrink-0 items-center rounded-full border border-[color-mix(in_srgb,var(--panel-ink)_30%,transparent)] px-3.5 text-[11px] font-bold uppercase tracking-wider transition-colors duration-300 hover:bg-[color-mix(in_srgb,var(--panel-ink)_10%,transparent)]"
          >
            ← Landing
          </button>
        </div>
      </div>
      <div className="mt-8">
        <h1 className="text-3xl leading-tight">Enter the market.</h1>
        <p className="mt-1.5 text-sm leading-relaxed text-[var(--dim)]">
          Choose how you want to enter — email, wallet, or a guest nickname.
        </p>
      </div>

      <div
        className="mt-8 grid grid-cols-2 gap-2"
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
        <p className="ap-mono text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--dim)]">
          {mode === "signup" ? "Create account with email" : "Email sign in"}
        </p>
        {mode === "signup" && (
          <div className="mt-4">
            <label htmlFor="auth-name" className={labelCls}>
              Display name (shown in deals)
            </label>
            <input
              id="auth-name"
              {...FIELDS.signUpWithEmail.display_name}
              className={inputCls}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="e.g. hasan"
              autoComplete="nickname"
            />
          </div>
        )}
        <div className="mt-4">
          <label htmlFor="auth-email" className={labelCls}>
            Email
          </label>
          <input
            id="auth-email"
            {...FIELDS.signInWithEmail.email}
            className={inputCls}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@email.com"
            autoComplete="email"
          />
        </div>
        <div className="mt-4">
          <label htmlFor="auth-password" className={labelCls}>
            Password{mode === "signup" ? " (min. 8 characters)" : ""}
          </label>
          <input
            id="auth-password"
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
        <button
          type="submit"
          className={`${btnPrimary} mt-5 w-full`}
          disabled={busy || !ready}
        >
          {busy
            ? "Please wait…"
            : mode === "signup"
              ? "Sign up with email"
              : "Sign in with email"}
        </button>
        <p className="mt-3 text-xs leading-relaxed text-[var(--dim)]">
          Passwords are stored only as a salted PBKDF2 digest on the server —
          never in plain text.
        </p>
      </form>

      <p className="ap-mono mt-6 flex items-center gap-3 text-[11px] uppercase tracking-[0.18em] text-[var(--dim)]">
        <span className="h-px flex-1 border-t border-dashed border-[#b9b4a2] dark:border-[var(--border)]" />
        Or enter with
        <span className="h-px flex-1 border-t border-dashed border-[#b9b4a2] dark:border-[var(--border)]" />
      </p>

      <div className="mt-4 space-y-2">
        <button
          type="button"
          className={providerBtn}
          disabled={!providers.google}
          aria-describedby="google-note"
        >
          Continue with Google
          {!providers.google && (
            <span className="rounded bg-[var(--surface2)] px-2 py-0.5 text-[10px] text-[var(--dim)]">
              Setup required
            </span>
          )}
        </button>
        <p id="google-note" className="text-xs text-[var(--dim)]">
          {providers.google
            ? "Opens Google sign-in."
            : "Google sign-in is not available yet — the OAuth credentials are not configured on the server. Use email or a wallet for now."}
        </p>
        <button
          type="button"
          className={providerBtn}
          disabled={!providers.x}
          aria-describedby="x-note"
        >
          Continue with X
          {!providers.x && (
            <span className="rounded bg-[var(--surface2)] px-2 py-0.5 text-[10px] text-[var(--dim)]">
              Setup required
            </span>
          )}
        </button>
        <p id="x-note" className="text-xs text-[var(--dim)]">
          {providers.x
            ? "Opens X sign-in."
            : "X sign-in is not available yet — the OAuth credentials are not configured on the server. Use email or a wallet for now."}
        </p>
        <button
          type="button"
          className={providerBtn}
          disabled={walletBusy !== ""}
          onClick={() => void connectWallet("evm")}
        >
          {walletBusy === "evm"
            ? "Connecting…"
            : wallet.evmAddress
              ? `Wallet connected · ${shortAddr(wallet.evmAddress)}`
              : "Connect Wallet — ETH (EVM)"}
        </button>
        <button
          type="button"
          className={providerBtn}
          disabled={walletBusy !== ""}
          onClick={() => void connectWallet("sol")}
        >
          {walletBusy === "sol"
            ? "Connecting…"
            : wallet.solAddress
              ? `Wallet connected · ${shortAddr(wallet.solAddress)}`
              : "Connect Wallet — SOL (Solana)"}
        </button>
        <p className="text-xs text-[var(--dim)]">
          Wallet entry uses the same ETH / SOL wallet you pay with at
          checkout. No message signature is requested just to enter.
        </p>
      </div>

      <button
        type="button"
        onClick={onGuest}
        className="ap-mono mt-8 self-center text-[11px] font-bold uppercase tracking-wider text-[var(--dim)] underline underline-offset-4"
      >
        Continue as guest with a nickname
      </button>
    </main>
  );
}

function IdentityBar({
  name,
  locked,
  onSave,
}: {
  name: string;
  locked: boolean;
  onSave: (n: string) => void;
}) {
  const [draft, setDraft] = useState(name);
  useEffect(() => setDraft(name), [name]);
  return (
    <section className="pb-3 pt-6">
      <p className="ap-mono text-[11px] font-bold uppercase tracking-[0.22em] text-[var(--dim)]">
        OTC Marketplace — Points · Whitelist · NFT
      </p>
      <h1 className="mt-2 text-3xl leading-tight sm:text-4xl">
        Trade OTC. Funds stay in escrow until the asset lands.
      </h1>
      <p className="mt-2 max-w-xl text-sm leading-relaxed text-[var(--dim)]">
        Pay with ETH or SOL from your wallet to the escrow address. The AI
        Admin checks the evidence; the multisig approves every release.
      </p>
      {locked ? (
        <p className="mt-4 text-sm text-[var(--dim)]">
          You trade as{" "}
          <span className="mono font-bold text-[var(--text)]">{name}</span> —
          the display name on your account.
        </p>
      ) : (
        <>
          <form
            className="mt-4 flex items-end gap-2"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              onSave(draft.trim());
            }}
          >
            <div className="flex-1">
              <label htmlFor="my-name" className={labelCls}>
                Your nickname (your name in deals)
              </label>
              <input
                id="my-name"
                className={inputCls}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="e.g. hasan"
                maxLength={40}
              />
            </div>
            <button type="submit" className={btnPrimary}>
              Use name
            </button>
          </form>
          {name ? (
            <p className="mt-2 text-xs text-[var(--dim)]">
              Trading as{" "}
              <span className="mono font-bold text-[var(--text)]">{name}</span>.
              Change the nickname to act as the other side of a deal.
            </p>
          ) : (
            <p className="mt-2 text-xs font-semibold text-[var(--amber)]">
              Set a nickname first — you need one to list, buy, offer, and
              chat.
            </p>
          )}
        </>
      )}
    </section>
  );
}

function WalletBar({
  wallet,
  onError,
}: {
  wallet: WalletProps;
  onError: (e: unknown) => void;
}) {
  const [busy, setBusy] = useState<"evm" | "sol" | "">("");
  const connect = async (kind: "evm" | "sol") => {
    setBusy(kind);
    try {
      if (kind === "evm") await wallet.connectEvm();
      else await wallet.connectSol();
    } catch (e) {
      onError(e);
    } finally {
      setBusy("");
    }
  };
  return (
    <section aria-label="Connect payment wallet" className={`${cardCls} mt-5`}>
      <div className="flex flex-wrap items-center gap-2">
        <p className="ap-mono text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--dim)]">
          Connect wallet — pay with ETH / SOL
        </p>
        <span className="ap-mono ml-auto flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--dim)]">
          <span
            className={`h-1.5 w-1.5 rounded-full ${wallet.evmAddress || wallet.solAddress ? "bg-[var(--green)]" : "bg-[var(--border)]"}`}
          />
          {wallet.evmAddress || wallet.solAddress
            ? "Ready to pay"
            : "Not connected"}
        </span>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className={wallet.evmAddress ? btnGhost : btnPrimary}
          disabled={busy !== ""}
          onClick={() => void connect("evm")}
        >
          {wallet.evmAddress
            ? `EVM connected: ${shortAddr(wallet.evmAddress)}`
            : busy === "evm"
              ? "Connecting…"
              : "Connect Wallet EVM (ETH)"}
        </button>
        <button
          type="button"
          className={wallet.solAddress ? btnGhost : btnPrimary}
          disabled={busy !== ""}
          onClick={() => void connect("sol")}
        >
          {wallet.solAddress
            ? `Solana connected: ${shortAddr(wallet.solAddress)}`
            : busy === "sol"
              ? "Connecting…"
              : "Connect Wallet Solana (SOL)"}
        </button>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-[var(--dim)]">
        Needed only when you pay at checkout. ETH on Ethereum, SOL on Solana.
      </p>
    </section>
  );
}

function MarketTab({
  data,
  name,
  token,
  wallet,
  onError,
  onDone,
  onOpenDeal,
}: {
  data: State;
  name: string;
  token: string;
  wallet: WalletProps;
  onError: (e: unknown) => void;
  onDone: () => void;
  onOpenDeal: (id: number) => void;
}) {
  const [filter, setFilter] = useState<"all" | Category>("all");
  const [query, setQuery] = useState("");
  const [showForm, setShowForm] = useState(false);

  const listings = data.listings.filter((l) => {
    if (l.status === "cancelled") return false;
    if (filter !== "all" && l.category !== filter) return false;
    if (
      query &&
      !`${l.title} ${l.project} ${l.seller_name}`
        .toLowerCase()
        .includes(query.toLowerCase())
    )
      return false;
    return true;
  });

  return (
    <section className="mt-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl">Active listings &amp; history</h2>
          <p className="ap-mono mt-1 text-[11px] uppercase tracking-[0.16em] text-[var(--dim)]">
            {listings.length} listing{listings.length === 1 ? "" : "s"} shown
          </p>
        </div>
        <button
          type="button"
          className={btnPrimary}
          onClick={() => setShowForm((v) => !v)}
          aria-expanded={showForm}
        >
          {showForm ? "Close form" : "+ Sell OTC"}
        </button>
      </div>

      {showForm && (
        <CreateListingForm
          name={name}
          token={token}
          onError={onError}
          onDone={() => {
            onDone();
            setShowForm(false);
          }}
        />
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        {(
          [
            ["all", "All"],
            ["points", "Points"],
            ["whitelist", "Whitelist"],
            ["nft", "NFT"],
            ["premarket", "Pre-Market"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
            className={`ap-mono rounded-full px-3.5 py-2 text-[11px] font-bold uppercase tracking-wider transition-colors duration-300 ${
              filter === key
                ? "bg-[var(--panel)] text-[var(--panel-ink)]"
                : "border border-[var(--border)] bg-[var(--surface)] text-[var(--dim)] hover:border-[var(--text)] hover:text-[var(--text)]"
            }`}
          >
            {label}
          </button>
        ))}
        <input
          aria-label="Search listings"
          className={`${inputCls} min-w-36 flex-1 rounded-full`}
          placeholder="Search project / seller…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {listings.length === 0 && (
        <div className={`${cardCls} mt-6 px-4 py-10 text-center`}>
          <p className="font-bold">No matching listings yet.</p>
          <p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-[var(--dim)]">
            Tap “+ Sell OTC” to post your first points, whitelist, NFT, or
            pre-market listing.
          </p>
        </div>
      )}

      <div className="mt-5 space-y-4">
        {listings.map((l) => (
          <ListingCard
            key={l.id}
            listing={l}
            offers={data.offers.filter((o) => o.listing_id === l.id)}
            name={name}
            token={token}
            wallet={wallet}
            feePercent={data.fee_percent}
            escrowEth={data.escrow_eth_address}
            escrowSol={data.escrow_sol_address}
            escrowSepolia={data.escrow_sepolia_address}
            onError={onError}
            onDone={onDone}
            onOpenDeal={onOpenDeal}
          />
        ))}
      </div>
    </section>
  );
}

function CreateListingForm({
  name,
  token,
  onError,
  onDone,
}: {
  name: string;
  token: string;
  onError: (e: unknown) => void;
  onDone: () => void;
}) {
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<Category>("points");
  const [project, setProject] = useState("");
  const [amount, setAmount] = useState("");
  const [unit, setUnit] = useState("points");
  const [price, setPrice] = useState("");
  const [currency, setCurrency] = useState<Listing["currency"]>("USDT");
  const [chain, setChain] = useState("");
  const [description, setDescription] = useState("");
  const [tokenSymbol, setTokenSymbol] = useState("");
  const [estTge, setEstTge] = useState("");
  const [collateralAmount, setCollateralAmount] = useState("");
  const [collateralCurrency, setCollateralCurrency] =
    useState<Listing["currency"]>("USDT");
  const [formError, setFormError] = useState("");
  const isPre = category === "premarket";

  const create = useMutation({
    mutationFn: async () =>
      await api.createListing({
        token,
        title,
        category,
        project,
        amount: Number(amount),
        unit: isPre && tokenSymbol.trim() ? tokenSymbol.trim() : unit,
        price: Number(price),
        currency,
        chain,
        seller_name: name,
        description,
        token_symbol: isPre ? tokenSymbol.trim() : "",
        est_tge: isPre ? estTge.trim() : "",
        collateral_amount: isPre ? Number(collateralAmount) : 0,
        collateral_currency: isPre ? collateralCurrency : "",
      }),
    onSuccess: onDone,
    onError,
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name) {
      setFormError("Set your nickname at the top first.");
      return;
    }
    if (!title.trim() || !project.trim()) {
      setFormError("Title and project name are required.");
      return;
    }
    if (!(Number(amount) > 0) || !(Number(price) > 0)) {
      setFormError("Amount and price must be greater than 0.");
      return;
    }
    if (isPre) {
      if (!tokenSymbol.trim()) {
        setFormError("Pre-market listings need the token symbol.");
        return;
      }
      if (!estTge.trim()) {
        setFormError(
          "Pre-market listings need the estimated TGE (a date or a period such as Q1 2027).",
        );
        return;
      }
      if (!chain.trim()) {
        setFormError("Pre-market listings need the settlement chain.");
        return;
      }
      if (!(Number(collateralAmount) > 0)) {
        setFormError(
          "Pre-market listings need a seller collateral amount greater than 0 — it compensates the buyer if you fail to deliver after TGE.",
        );
        return;
      }
    }
    setFormError("");
    create.mutate();
  };

  return (
    <form onSubmit={submit} className={`${cardCls} mt-4`}>
      <h3 className="text-lg font-bold">Post an OTC listing</h3>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <div className="col-span-2">
          <label htmlFor="lf-title" className={labelCls}>
            Listing title
          </label>
          <input
            id="lf-title"
            {...FIELDS.createListing.title}
            className={inputCls}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. 50,000 Monad Testnet Points"
          />
        </div>
        <div>
          <label htmlFor="lf-category" className={labelCls}>
            Asset type
          </label>
          <select
            id="lf-category"
            className={inputCls}
            value={category}
            onChange={(e) => setCategory(e.target.value as Category)}
          >
            <option value="points">Points Airdrop</option>
            <option value="whitelist">Whitelist</option>
            <option value="nft">NFT</option>
            <option value="premarket">Pre-Market (pre-TGE)</option>
          </select>
        </div>
        <div>
          <label htmlFor="lf-project" className={labelCls}>
            Project
          </label>
          <input
            id="lf-project"
            {...FIELDS.createListing.project}
            className={inputCls}
            value={project}
            onChange={(e) => setProject(e.target.value)}
            placeholder="e.g. Monad"
          />
        </div>
        {isPre && (
          <>
            <div>
              <label htmlFor="lf-token" className={labelCls}>
                Token symbol
              </label>
              <input
                id="lf-token"
                {...FIELDS.createListing.token_symbol}
                className={inputCls}
                value={tokenSymbol}
                onChange={(e) => setTokenSymbol(e.target.value)}
                placeholder="e.g. MON"
              />
            </div>
            <div>
              <label htmlFor="lf-tge" className={labelCls}>
                Estimated TGE
              </label>
              <input
                id="lf-tge"
                {...FIELDS.createListing.est_tge}
                className={inputCls}
                value={estTge}
                onChange={(e) => setEstTge(e.target.value)}
                placeholder="e.g. 2027-03-15 or Q1 2027"
              />
            </div>
          </>
        )}
        <div>
          <label htmlFor="lf-amount" className={labelCls}>
            {isPre ? "Number of tokens" : "Amount"}
          </label>
          <input
            id="lf-amount"
            {...FIELDS.createListing.amount}
            className={`${inputCls} mono`}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="50000"
            inputMode="decimal"
          />
        </div>
        {!isPre && (
          <div>
            <label htmlFor="lf-unit" className={labelCls}>
              Unit
            </label>
            <input
              id="lf-unit"
              {...FIELDS.createListing.unit}
              className={inputCls}
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              placeholder="points / slot / NFT"
            />
          </div>
        )}
        <div>
          <label htmlFor="lf-price" className={labelCls}>
            {isPre ? "Price per token" : "Total price"}
          </label>
          <input
            id="lf-price"
            {...FIELDS.createListing.price}
            className={`${inputCls} mono`}
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder="250"
            inputMode="decimal"
          />
        </div>
        <div>
          <label htmlFor="lf-currency" className={labelCls}>
            Priced in
          </label>
          <select
            id="lf-currency"
            className={inputCls}
            value={currency}
            onChange={(e) =>
              setCurrency(e.target.value as Listing["currency"])
            }
          >
            <option value="USDT">USDT</option>
            <option value="USDC">USDC</option>
            <option value="SOL">SOL</option>
            <option value="ETH">ETH</option>
          </select>
        </div>
        {isPre && (
          <>
            <div>
              <label htmlFor="lf-collateral" className={labelCls}>
                Seller collateral amount
              </label>
              <input
                id="lf-collateral"
                {...FIELDS.createListing.collateral_amount}
                className={`${inputCls} mono`}
                value={collateralAmount}
                onChange={(e) => setCollateralAmount(e.target.value)}
                placeholder="e.g. 500"
                inputMode="decimal"
              />
            </div>
            <div>
              <label htmlFor="lf-collateral-cur" className={labelCls}>
                Collateral currency
              </label>
              <select
                id="lf-collateral-cur"
                className={inputCls}
                value={collateralCurrency}
                onChange={(e) =>
                  setCollateralCurrency(e.target.value as Listing["currency"])
                }
              >
                <option value="USDT">USDT</option>
                <option value="USDC">USDC</option>
                <option value="SOL">SOL</option>
                <option value="ETH">ETH</option>
              </select>
            </div>
            <p className="col-span-2 text-xs leading-relaxed text-[var(--dim)]">
              Collateral must be an asset the escrow wallets can hold —
              ETH, SOL, USDT or USDC (on the chain the buyer pays on).
              Pre-market flow: the buyer pays into escrow and the admin
              verifies the payment on-chain; then you lock this collateral
              into the same escrow wallet and record its tx hash in the deal
              room — the admin verifies it too before it counts as locked.
              The deal waits for TGE; opening the settlement window requires
              the token contract, TGE evidence, the buyer&apos;s receiving
              wallet and a delivery deadline, and in that window you deliver
              the token. If delivery succeeds, the multisig owner releases
              the payment and your collateral back to you. If you fail to
              deliver, the buyer is refunded and compensated from this
              collateral. Escrow is a manual multisig wallet — not a
              trustless smart contract.
            </p>
          </>
        )}
        <div className="col-span-2">
          <label htmlFor="lf-chain" className={labelCls}>
            {isPre ? "Settlement chain (where the token is delivered)" : "Chain / network (optional)"}
          </label>
          <input
            id="lf-chain"
            {...FIELDS.createListing.chain}
            className={inputCls}
            value={chain}
            onChange={(e) => setChain(e.target.value)}
            placeholder={
              isPre
                ? "e.g. Solana, Ethereum, Base"
                : "e.g. Solana, EVM, testnet account"
            }
          />
        </div>
        <div className="col-span-2">
          <label htmlFor="lf-desc" className={labelCls}>
            Terms &amp; handover method
          </label>
          <textarea
            id="lf-desc"
            {...FIELDS.createListing.description}
            className={inputCls}
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g. Points are attached to the account; handover = email + 2FA change together in chat after funds enter escrow."
          />
        </div>
      </div>
      {formError && (
        <p className="mt-2 text-sm font-semibold text-[var(--red)]">
          {formError}
        </p>
      )}
      <button
        type="submit"
        className={`${btnPrimary} mt-3 w-full`}
        disabled={create.isPending}
      >
        {create.isPending ? "Posting…" : "Post listing"}
      </button>
    </form>
  );
}

function CheckoutSummary({
  price,
  currency,
  feePercent,
  escrowEth,
  escrowSol,
  escrowSepolia,
  chain,
  network,
  rateStr,
  onChainChange,
  onNetworkChange,
  onRateChange,
}: {
  price: number;
  currency: string;
  feePercent: number;
  escrowEth: string;
  escrowSol: string;
  escrowSepolia: string;
  chain: PayChain;
  network: EthNetwork;
  rateStr: string;
  onChainChange: (c: PayChain) => void;
  onNetworkChange: (n: EthNetwork) => void;
  onRateChange: (v: string) => void;
}) {
  const amt = computeAmounts(price, currency, chain, feePercent, Number(rateStr));
  const isSepolia = chain === "ethereum" && network === "sepolia";
  const escrowAddress =
    chain === "solana"
      ? escrowSol
      : isSepolia
        ? escrowSepolia
        : escrowEth;
  return (
    <div>
      <div className="flex gap-2" role="group" aria-label="Choose payment asset">
        {(
          [
            ["ethereum", "ETH — Ethereum"],
            ["solana", "SOL — Solana"],
          ] as [PayChain, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={chain === key}
            onClick={() => onChainChange(key)}
            className={`ap-mono h-12 flex-1 rounded-lg px-3 text-xs font-bold uppercase tracking-wider ${
              chain === key
                ? "bg-[var(--panel)] text-[var(--panel-ink)]"
                : "border border-[var(--border)] text-[var(--dim)]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {chain === "ethereum" && (
        <div className="mt-2">
          <div
            className="flex gap-2"
            role="group"
            aria-label="Choose ETH network"
          >
            {(
              [
                ["mainnet", "Ethereum mainnet"],
                ["sepolia", "Sepolia testnet"],
              ] as [EthNetwork, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={network === key}
                onClick={() => onNetworkChange(key)}
                className={`ap-mono h-10 flex-1 rounded-lg px-3 text-[11px] font-bold uppercase tracking-wider ${
                  network === key
                    ? key === "sepolia"
                      ? "bg-[var(--accent)] text-[var(--accent-ink)]"
                      : "bg-[var(--panel)] text-[var(--panel-ink)]"
                    : "border border-[var(--border)] text-[var(--dim)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {isSepolia && (
            <p className="mt-2 rounded-lg border border-dashed border-[var(--accent)] px-3 py-2 text-xs leading-relaxed">
              <span className="font-bold uppercase">Testnet mode.</span>{" "}
              This payment runs on the Sepolia testnet (chain 11155111)
              with test ETH that has no real value — use it to try the
              full flow end-to-end. Your wallet will be asked to switch
              to Sepolia, and the payment goes to the separate Sepolia
              escrow address below, never the mainnet one.
            </p>
          )}
        </div>
      )}

      {!amt.sameAsset && (
        <div className="mt-3">
          <label htmlFor="checkout-rate" className={labelCls}>
            Agreed rate: 1 {amt.asset} = … {currency}
          </label>
          <input
            id="checkout-rate"
            className={`${inputCls} mono`}
            value={rateStr}
            onChange={(e) => onRateChange(e.target.value)}
            placeholder={`e.g. the value of 1 ${amt.asset} in ${currency} as agreed in chat`}
            inputMode="decimal"
          />
          <p className="mt-1 text-xs text-[var(--dim)]">
            The listing is priced in {currency} and paid in {amt.asset}.
            The app provides no market rate — enter the rate agreed with
            the seller in chat.
          </p>
        </div>
      )}

      <div className="mono mt-3 space-y-1 rounded-lg bg-[var(--surface2)] px-3 py-2 text-sm">
        <p className="flex justify-between gap-3">
          <span className="text-[var(--dim)]">Listing price</span>
          <span>
            {fmtNum(price)} {currency}
          </span>
        </p>
        {!amt.sameAsset && (
          <p className="flex justify-between gap-3">
            <span className="text-[var(--dim)]">Price in {amt.asset}</span>
            <span>
              {amt.paymentAmount > 0 ? fmtNum(amt.paymentAmount) : "—"}{" "}
              {amt.asset}
            </span>
          </p>
        )}
        <p className="flex justify-between gap-3">
          <span className="text-[var(--dim)]">
            Platform fee ({feePercent}%)
          </span>
          <span>
            {fmtNum(amt.feeAmount)} {amt.asset}
          </span>
        </p>
        <p className="flex justify-between gap-3 border-t border-[var(--border)] pt-1 font-extrabold">
          <span>Total to pay</span>
          <span>
            {amt.total > 0 ? fmtNum(amt.total) : "—"} {amt.asset}
          </span>
        </p>
        <p className="pt-1 text-xs break-all">
          <span className="text-[var(--dim)]">
            Escrow destination ({amt.asset}
            {isSepolia ? " · Sepolia testnet" : ""}):
          </span>{" "}
          {escrowAddress || "not set by admin yet"}
        </p>
      </div>

      {!escrowAddress && (
        <p className="mt-2 text-sm font-semibold text-[var(--red)]">
          {isSepolia
            ? "The Sepolia testnet escrow address has not been set by the admin in the Admin web. Sepolia payments stay disabled until it is set — the app never falls back to the mainnet address or a sample address."
            : `The ${amt.asset} escrow address has not been set by the admin in the Admin web. The pay button stays disabled until it is set — the app never uses a sample address.`}
        </p>
      )}
      <p className="mt-2 text-xs text-[var(--dim)]">
        Paid to the multisig escrow wallet — not a smart contract. The
        owner releases or refunds after verification.
      </p>
    </div>
  );
}

function WalletCheckout({
  dealId,
  price,
  currency,
  buyerName,
  token,
  feePercent,
  escrowEth,
  escrowSol,
  escrowSepolia,
  wallet,
  initialChain,
  initialNetwork,
  initialRate,
  onError,
  onPaid,
}: {
  dealId: number;
  price: number;
  currency: string;
  buyerName: string;
  token: string;
  feePercent: number;
  escrowEth: string;
  escrowSol: string;
  escrowSepolia: string;
  wallet: WalletProps;
  initialChain?: PayChain;
  initialNetwork?: EthNetwork;
  initialRate?: string;
  onError: (e: unknown) => void;
  onPaid: () => void;
}) {
  const [chain, setChain] = useState<PayChain>(
    initialChain ?? (currency === "SOL" ? "solana" : "ethereum"),
  );
  const [network, setNetwork] = useState<EthNetwork>(
    initialNetwork ?? "mainnet",
  );
  const [rateStr, setRateStr] = useState(initialRate ?? "");
  const [step, setStep] = useState<"form" | "confirm">("form");
  const [busy, setBusy] = useState("");
  const [localErr, setLocalErr] = useState("");
  const [simNote, setSimNote] = useState("");

  const amt = computeAmounts(price, currency, chain, feePercent, Number(rateStr));
  const isSepolia = chain === "ethereum" && network === "sepolia";
  const escrowAddress =
    chain === "solana"
      ? escrowSol
      : isSepolia
        ? escrowSepolia
        : escrowEth;
  const connected = chain === "ethereum" ? wallet.evmAddress : wallet.solAddress;
  const chainLabel =
    chain === "solana"
      ? "Solana mainnet (SOL)"
      : isSepolia
        ? "Sepolia testnet — chain 11155111 (ETH, test funds only)"
        : "Ethereum mainnet (ETH)";

  const record = useMutation({
    mutationFn: async (tx: string) =>
      await api.recordWalletPayment({
        deal_id: dealId,
        actor_name: buyerName,
        token,
        chain,
        network: chain === "ethereum" ? network : "mainnet",
        payment_tx: tx,
        payment_amount: amt.paymentAmount,
        payer_wallet: connected,
      }),
    onSuccess: onPaid,
    onError,
  });

  const fail = (e: unknown) =>
    setLocalErr(e instanceof Error ? e.message : "Wallet operation failed.");

  const doConnect = async () => {
    setLocalErr("");
    setBusy("connect");
    try {
      if (chain === "ethereum") await wallet.connectEvm(network);
      else await wallet.connectSol();
    } catch (e) {
      fail(e);
    } finally {
      setBusy("");
    }
  };

  const doSimulate = async () => {
    setLocalErr("");
    setBusy("simulate");
    try {
      let from = connected;
      if (!from) {
        from =
          chain === "ethereum"
            ? await wallet.connectEvm(network)
            : await wallet.connectSol();
      }
      if (chain === "ethereum")
        await simulateEthPayment(from, escrowAddress, amt.total, network);
      else await simulateSolPayment(from, escrowAddress, amt.total);
      setSimNote(
        isSepolia
          ? "Simulation succeeded on the Sepolia testnet — the transaction should execute from your wallet."
          : "Simulation succeeded — the transaction should execute from your wallet.",
      );
      setStep("confirm");
    } catch (e) {
      fail(e);
    } finally {
      setBusy("");
    }
  };

  const doSend = async () => {
    setLocalErr("");
    setBusy("send");
    try {
      const tx =
        chain === "ethereum"
          ? await sendEthPayment(connected, escrowAddress, amt.total, network)
          : await sendSolPayment(connected, escrowAddress, amt.total);
      record.mutate(tx);
    } catch (e) {
      fail(e);
    } finally {
      setBusy("");
    }
  };

  const payDisabled =
    !escrowAddress || amt.total <= 0 || busy !== "" || record.isPending;

  return (
    <div className="rounded-lg border border-[var(--text)] bg-[var(--surface)] p-3">
      <p className="flex flex-wrap items-center gap-2 text-sm font-extrabold">
        Checkout — pay to escrow
        {isSepolia && <TestnetBadge />}
      </p>

      {step === "form" && (
        <>
          <div className="mt-2">
            <CheckoutSummary
              price={price}
              currency={currency}
              feePercent={feePercent}
              escrowEth={escrowEth}
              escrowSol={escrowSol}
              escrowSepolia={escrowSepolia}
              chain={chain}
              network={network}
              rateStr={rateStr}
              onChainChange={(c) => setChain(c)}
              onNetworkChange={setNetwork}
              onRateChange={setRateStr}
            />
          </div>

          {connected ? (
            <p className="mono mt-2 text-xs text-[var(--dim)]">
              Payer wallet ({amt.asset}): {shortAddr(connected)}
            </p>
          ) : (
            <button
              type="button"
              className={`${btnPrimary} mt-3 w-full`}
              disabled={busy !== ""}
              onClick={() => void doConnect()}
            >
              {busy === "connect"
                ? "Connecting…"
                : `Connect ${amt.asset} wallet to pay`}
            </button>
          )}

          {localErr && (
            <p className="mt-2 text-sm font-semibold text-[var(--red)]">
              {localErr}
            </p>
          )}

          <button
            type="button"
            className={`${btnPrimary} mt-3 w-full`}
            disabled={payDisabled}
            onClick={() => void doSimulate()}
          >
            {busy === "simulate"
              ? "Simulating transaction…"
              : "Simulate & continue to confirmation"}
          </button>
          {!escrowAddress && (
            <p className="mt-1 text-xs text-[var(--red)]">
              {isSepolia
                ? "The pay button is disabled because the Sepolia testnet escrow address has not been set by the admin."
                : `The pay button is disabled because the ${amt.asset} escrow address has not been set by the admin.`}
            </p>
          )}
          {!amt.sameAsset && amt.total <= 0 && escrowAddress && (
            <p className="mt-1 text-xs text-[var(--red)]">
              Enter the agreed rate first so the total can be calculated.
            </p>
          )}
        </>
      )}

      {step === "confirm" && (
        <div className="mt-2">
          <p className="flex flex-wrap items-center gap-2 text-sm font-bold">
            Payment confirmation summary
            {isSepolia && <TestnetBadge />}
          </p>
          {isSepolia && (
            <p className="mt-2 rounded-lg border border-dashed border-[var(--accent)] px-3 py-2 text-xs leading-relaxed">
              Testnet payment — this moves Sepolia test ETH only. No real
              funds leave your wallet.
            </p>
          )}
          <div className="mono mt-2 space-y-1 rounded-lg bg-[var(--surface2)] px-3 py-2 text-xs break-all">
            <p>
              <span className="text-[var(--dim)]">From wallet:</span>{" "}
              {connected}
            </p>
            <p>
              <span className="text-[var(--dim)]">To escrow:</span>{" "}
              {escrowAddress}
            </p>
            <p>
              <span className="text-[var(--dim)]">Chain / token:</span>{" "}
              {chainLabel}
            </p>
            <p>
              <span className="text-[var(--dim)]">Price:</span>{" "}
              {fmtNum(amt.paymentAmount)} {amt.asset}
            </p>
            <p>
              <span className="text-[var(--dim)]">
                Platform fee ({feePercent}%):
              </span>{" "}
              {fmtNum(amt.feeAmount)} {amt.asset}
            </p>
            <p className="font-extrabold">
              <span className="text-[var(--dim)]">Total sent:</span>{" "}
              {fmtNum(amt.total)} {amt.asset}
            </p>
          </div>
          <p className="mt-2 text-xs font-semibold text-[var(--green)]">
            {simNote}
          </p>
          <p className="mt-1 text-xs text-[var(--dim)]">
            After sending, the payment sits at pending verification: the
            admin checks the recipient, asset, amount, chain and
            confirmations on-chain, and only then do the funds count as
            escrow funded in the multisig wallet until the multisig owner
            releases or refunds them. The fee and total above are
            recalculated by the server from the admin&apos;s fee setting
            when the payment is recorded.
          </p>
          {localErr && (
            <p className="mt-2 text-sm font-semibold text-[var(--red)]">
              {localErr}
            </p>
          )}
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              className={`${btnPrimary} flex-1`}
              disabled={busy !== "" || record.isPending}
              onClick={() => void doSend()}
            >
              {busy === "send" || record.isPending
                ? "Waiting for wallet signature…"
                : "Sign & send payment"}
            </button>
            <button
              type="button"
              className={btnGhost}
              disabled={busy !== "" || record.isPending}
              onClick={() => setStep("form")}
            >
              Back
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ListingCard({
  listing: l,
  offers,
  name,
  token,
  wallet,
  feePercent,
  escrowEth,
  escrowSol,
  escrowSepolia,
  onError,
  onDone,
  onOpenDeal,
}: {
  listing: Listing;
  offers: Offer[];
  name: string;
  token: string;
  wallet: WalletProps;
  feePercent: number;
  escrowEth: string;
  escrowSol: string;
  escrowSepolia: string;
  onError: (e: unknown) => void;
  onDone: () => void;
  onOpenDeal: (id: number) => void;
}) {
  const mine = name !== "" && l.seller_name === name;
  const pendingOffers = offers.filter((o) => o.status === "pending");
  const [showCheckout, setShowCheckout] = useState(false);
  const [createdDealId, setCreatedDealId] = useState<number | null>(null);
  const [payChain, setPayChain] = useState<PayChain>(
    l.currency === "SOL" ? "solana" : "ethereum",
  );
  const [payNetwork, setPayNetwork] = useState<EthNetwork>("mainnet");
  const [payRate, setPayRate] = useState("");

  const buy = useMutation({
    mutationFn: async () =>
      await api.buyNow({ listing_id: l.id, buyer_name: name, token }),
    onSuccess: (r) => {
      setCreatedDealId(r.deal_id);
      onDone();
    },
    onError,
  });
  const cancel = useMutation({
    mutationFn: async () =>
      await api.cancelListing({ listing_id: l.id, seller_name: name, token }),
    onSuccess: onDone,
    onError,
  });

  const statusBadge =
    l.status === "active"
      ? null
      : l.status === "in_deal"
        ? "In a deal"
        : "Sold";
  // Pre-market listings price per token; the deal (and its checkout) is for
  // the full amount, so the checkout works on the total.
  const dealTotal =
    l.category === "premarket"
      ? Math.round(l.price * l.amount * 1e8) / 1e8
      : l.price;

  return (
    <article
      className={`${cardCls} transition-colors duration-300 hover:border-[var(--text)]`}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <span className="ap-mono inline-flex items-center gap-1.5 rounded-full border border-dashed border-[#b9b4a2] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text)] dark:border-[var(--border)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
            {CATEGORY_LABEL[l.category]}
          </span>
          {statusBadge && (
            <span className="ap-mono ml-2 rounded-full border border-[var(--border)] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--dim)]">
              {statusBadge}
            </span>
          )}
          <h3 className="mt-2.5 text-lg font-bold leading-snug">{l.title}</h3>
          <p className="mt-0.5 text-xs leading-relaxed text-[var(--dim)]">
            {l.project}
            {l.chain ? ` · ${l.chain}` : ""} · seller{" "}
            <span className="mono">{l.seller_name}</span>
            {mine ? " (you)" : ""} · {fmtTime(l.created_at)}
          </p>
        </div>
        <div className="shrink-0 rounded-lg bg-[var(--surface2)] px-3 py-2 text-right">
          <p className="mono whitespace-nowrap text-lg font-bold leading-tight">
            {fmtNum(l.price)}{" "}
            <span className="text-sm text-[var(--amber)]">{l.currency}</span>
          </p>
          <p className="mono text-xs text-[var(--dim)]">
            {l.category === "premarket"
              ? `per token · ${fmtNum(l.amount)} ${l.token_symbol || l.unit}`
              : `${fmtNum(l.amount)} ${l.unit}`}
          </p>
          {l.category === "premarket" && (
            <p className="mono text-xs font-bold">
              Total {fmtNum(Math.round(l.price * l.amount * 1e8) / 1e8)}{" "}
              {l.currency}
            </p>
          )}
        </div>
      </div>

      {l.category === "premarket" && (
        <div className="mono mt-3 grid grid-cols-2 gap-x-3 gap-y-1 rounded-lg bg-[var(--surface2)] px-3 py-2 text-xs sm:grid-cols-4">
          <p>
            <span className="text-[var(--dim)]">Token:</span>{" "}
            {l.token_symbol || "—"}
          </p>
          <p>
            <span className="text-[var(--dim)]">Est. TGE:</span>{" "}
            {l.est_tge || "—"}
          </p>
          <p>
            <span className="text-[var(--dim)]">Settlement:</span>{" "}
            {l.chain || "—"}
          </p>
          <p>
            <span className="text-[var(--dim)]">Seller collateral:</span>{" "}
            {fmtNum(l.collateral_amount)} {l.collateral_currency}
          </p>
          <p className="col-span-2 sm:col-span-4">
            <span className="text-[var(--dim)]">Collateral coverage:</span>{" "}
            {collateralCoverage(
              l.collateral_amount,
              l.collateral_currency,
              Math.round(l.price * l.amount * 1e8) / 1e8,
              l.currency,
            )}
          </p>
        </div>
      )}

      {l.description && (
        <p className="mt-3 text-sm leading-relaxed text-[var(--dim)]">
          {l.description}
        </p>
      )}

      {l.status === "active" && !mine && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={btnPrimary}
            disabled={!name}
            aria-expanded={showCheckout}
            onClick={() => {
              setCreatedDealId(null);
              setShowCheckout((v) => !v);
            }}
          >
            {showCheckout ? "Close checkout" : "Buy now"}
          </button>
          <OfferForm listing={l} name={name} token={token} onError={onError} onDone={onDone} />
        </div>
      )}

      {l.status === "active" && !mine && showCheckout && (
        <div className="mt-3 rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-3">
          {createdDealId === null ? (
            <>
              <p className="text-sm font-extrabold">
                Checkout — {l.title}
              </p>
              <div className="mt-2">
                <CheckoutSummary
                  price={dealTotal}
                  currency={l.currency}
                  feePercent={feePercent}
                  escrowEth={escrowEth}
                  escrowSol={escrowSol}
                  escrowSepolia={escrowSepolia}
                  chain={payChain}
                  network={payNetwork}
                  rateStr={payRate}
                  onChainChange={setPayChain}
                  onNetworkChange={setPayNetwork}
                  onRateChange={setPayRate}
                />
              </div>
              <button
                type="button"
                className={`${btnPrimary} mt-3 w-full`}
                disabled={buy.isPending}
                onClick={() => buy.mutate()}
              >
                {buy.isPending
                  ? "Creating deal…"
                  : "Create deal & continue to wallet payment"}
              </button>
              <p className="mt-1 text-xs text-[var(--dim)]">
                Step 1 of 2 — the deal is created and the listing locks.
                You pay in the next step, and can still cancel before paying.
              </p>
            </>
          ) : (
            <>
              <WalletCheckout
                dealId={createdDealId}
                price={dealTotal}
                currency={l.currency}
                buyerName={name}
                token={token}
                feePercent={feePercent}
                escrowEth={escrowEth}
                escrowSol={escrowSol}
                escrowSepolia={escrowSepolia}
                wallet={wallet}
                initialChain={payChain}
                initialNetwork={payNetwork}
                initialRate={payRate}
                onError={onError}
                onPaid={() => {
                  setShowCheckout(false);
                  onDone();
                  onOpenDeal(createdDealId);
                }}
              />
              <button
                type="button"
                className={`${btnGhost} mt-2 w-full`}
                onClick={() => {
                  setShowCheckout(false);
                  onDone();
                  onOpenDeal(createdDealId);
                }}
              >
                Pay later from the deal room
              </button>
            </>
          )}
        </div>
      )}
      {l.status === "active" && !mine && !name && (
        <p className="mt-2 text-xs text-[var(--dim)]">
          Set your nickname above to buy or send an offer.
        </p>
      )}

      {l.status === "active" && mine && (
        <div className="mt-3">
          <button
            type="button"
            className={btnDanger}
            disabled={cancel.isPending}
            onClick={() => cancel.mutate()}
          >
            Cancel listing
          </button>
        </div>
      )}

      {mine && pendingOffers.length > 0 && (
        <div className="mt-3 border-t border-[var(--border)] pt-3">
          <p className="text-xs font-bold text-[var(--dim)]">
            INCOMING OFFERS ({pendingOffers.length})
          </p>
          <div className="mt-2 space-y-2">
            {pendingOffers.map((o) => (
              <OfferRow
                key={o.id}
                offer={o}
                currency={l.currency}
                sellerName={name}
                token={token}
                onError={onError}
                onDone={onDone}
                onOpenDeal={onOpenDeal}
              />
            ))}
          </div>
        </div>
      )}
      {!mine && offers.some((o) => o.buyer_name === name && name !== "") && (
        <div className="mt-3 border-t border-[var(--border)] pt-3">
          <p className="text-xs font-bold text-[var(--dim)]">YOUR OFFERS</p>
          {offers
            .filter((o) => o.buyer_name === name)
            .map((o) => (
              <p key={o.id} className="mono mt-1 text-sm">
                {fmtNum(o.price)} {l.currency} —{" "}
                {o.status === "pending"
                  ? "awaiting seller response"
                  : o.status === "accepted"
                    ? "accepted, deal created"
                    : "rejected"}
              </p>
            ))}
        </div>
      )}
    </article>
  );
}

function OfferForm({
  listing: l,
  name,
  token,
  onError,
  onDone,
}: {
  listing: Listing;
  name: string;
  token: string;
  onError: (e: unknown) => void;
  onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [price, setPrice] = useState("");
  const [message, setMessage] = useState("");
  const [err, setErr] = useState("");

  const offer = useMutation({
    mutationFn: async () =>
      await api.makeOffer({
        listing_id: l.id,
        buyer_name: name,
        price: Number(price),
        message,
        token,
      }),
    onSuccess: () => {
      onDone();
      setOpen(false);
      setPrice("");
      setMessage("");
    },
    onError,
  });

  if (!open) {
    return (
      <button
        type="button"
        className={btnGhost}
        disabled={!name}
        onClick={() => setOpen(true)}
      >
        Send offer
      </button>
    );
  }
  return (
    <form
      className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-3"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (!(Number(price) > 0)) {
          setErr("Offer price must be greater than 0.");
          return;
        }
        setErr("");
        offer.mutate();
      }}
    >
      <div className="flex flex-wrap gap-2">
        <div className="min-w-32 flex-1">
          <label htmlFor={`offer-price-${l.id}`} className={labelCls}>
            {l.category === "premarket"
              ? `Offer price per token (${l.currency})`
              : `Offer price (${l.currency})`}
          </label>
          <input
            id={`offer-price-${l.id}`}
            {...FIELDS.makeOffer.price}
            className={`${inputCls} mono`}
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            inputMode="decimal"
            placeholder={String(l.price)}
          />
        </div>
        <div className="min-w-40 flex-[2]">
          <label htmlFor={`offer-msg-${l.id}`} className={labelCls}>
            Message to seller
          </label>
          <input
            id={`offer-msg-${l.id}`}
            {...FIELDS.makeOffer.message}
            className={inputCls}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="e.g. can close tonight"
          />
        </div>
      </div>
      {err && (
        <p className="mt-1 text-xs font-semibold text-[var(--red)]">{err}</p>
      )}
      <div className="mt-2 flex gap-2">
        <button
          type="submit"
          className={btnPrimary}
          disabled={offer.isPending}
        >
          {offer.isPending ? "Sending…" : "Send offer"}
        </button>
        <button
          type="button"
          className={btnGhost}
          onClick={() => setOpen(false)}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

function OfferRow({
  offer: o,
  currency,
  sellerName,
  token,
  onError,
  onDone,
  onOpenDeal,
}: {
  offer: Offer;
  currency: string;
  sellerName: string;
  token: string;
  onError: (e: unknown) => void;
  onDone: () => void;
  onOpenDeal: (id: number) => void;
}) {
  const respond = useMutation({
    mutationFn: async (accept: boolean) =>
      await api.respondOffer({
        offer_id: o.id,
        seller_name: sellerName,
        accept,
        token,
      }),
    onSuccess: (r) => {
      onDone();
      if (r.deal_id != null) onOpenDeal(r.deal_id);
    },
    onError,
  });
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2">
      <div>
        <p className="mono text-sm font-bold">
          {fmtNum(o.price)} {currency}{" "}
          <span className="font-normal text-[var(--dim)]">
            from {o.buyer_name}
          </span>
        </p>
        {o.message && <p className="text-xs text-[var(--dim)]">{o.message}</p>}
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          className={btnPrimary}
          disabled={respond.isPending}
          onClick={() => respond.mutate(true)}
        >
          Accept
        </button>
        <button
          type="button"
          className={btnGhost}
          disabled={respond.isPending}
          onClick={() => respond.mutate(false)}
        >
          Reject
        </button>
      </div>
    </div>
  );
}

function DealsTab({
  data,
  name,
  token,
  wallet,
  openDealId,
  onOpenDeal,
  onError,
  onDone,
}: {
  data: State;
  name: string;
  token: string;
  wallet: WalletProps;
  openDealId: number | null;
  onOpenDeal: (id: number | null) => void;
  onError: (e: unknown) => void;
  onDone: () => void;
}) {
  const myDeals = data.deals.filter(
    (d) => name !== "" && (d.buyer_name === name || d.seller_name === name),
  );
  const otherDeals = data.deals.filter(
    (d) => !(name !== "" && (d.buyer_name === name || d.seller_name === name)),
  );
  const openDeal = data.deals.find((d) => d.id === openDealId) ?? null;

  const renderRow = (d: Deal) => {
    const meta = STATUS_META[d.status];
    const role =
      d.buyer_name === name
        ? "you are the buyer"
        : d.seller_name === name
          ? "you are the seller"
          : `${d.buyer_name} ↔ ${d.seller_name}`;
    return (
      <button
        key={d.id}
        type="button"
        onClick={() => onOpenDeal(d.id)}
        className={`w-full rounded-lg border px-4 py-3.5 text-left shadow-[0_1px_3px_rgba(35,35,35,0.05)] transition-all duration-300 hover:border-[var(--text)] ${
          openDealId === d.id
            ? "border-[var(--text)] bg-[var(--surface)]"
            : "border-dashed border-[#b9b4a2] bg-[var(--surface)] dark:border-[var(--border)]"
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-bold leading-snug">{d.listing_title}</p>
            <p className="mt-0.5 text-xs text-[var(--dim)]">
              {CATEGORY_LABEL[d.category]}
              {d.category === "premarket" && d.tge_date
                ? ` · est. TGE ${d.tge_date}`
                : ""}{" "}
              · {role} · updated {fmtTime(d.updated_at)}
            </p>
            {d.payment_chain === "sepolia" && (
              <p className="mt-1.5">
                <TestnetBadge />
              </p>
            )}
          </div>
          <div className="shrink-0 text-right">
            <p className="mono font-bold whitespace-nowrap">
              {fmtNum(d.price)}{" "}
              <span className="text-xs text-[var(--dim)]">{d.currency}</span>
            </p>
            <p
              className="mt-0.5 flex items-center justify-end gap-1.5 text-xs font-bold"
              style={{ color: toneColor(meta.tone) }}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ background: toneColor(meta.tone) }}
              />
              {meta.label}
            </p>
          </div>
        </div>
      </button>
    );
  };

  return (
    <section className="mt-8">
      <h2 className="text-2xl">My deals</h2>
      {myDeals.length === 0 && (
        <p className="mt-2 text-sm text-[var(--dim)]">
          No deals under the name{" "}
          <span className="mono">{name || "(no name set yet)"}</span>. Buy a
          listing or accept an offer in the OTC Market to open a deal room.
        </p>
      )}
      <div className="mt-4 space-y-3">{myDeals.map(renderRow)}</div>

      {otherDeals.length > 0 && (
        <>
          <h3 className="ap-mono mt-8 text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--dim)]">
            All deals on the platform ({otherDeals.length})
          </h3>
          <div className="mt-3 space-y-3">{otherDeals.map(renderRow)}</div>
        </>
      )}

      {openDeal && (
        <DealRoom
          key={openDeal.id}
          dealId={openDeal.id}
          name={name}
          token={token}
          wallet={wallet}
          escrowEth={data.escrow_eth_address}
          escrowSol={data.escrow_sol_address}
          escrowSepolia={data.escrow_sepolia_address}
          feePercent={data.fee_percent}
          onError={onError}
          onDone={onDone}
          onClose={() => onOpenDeal(null)}
        />
      )}
    </section>
  );
}

function DealRoom({
  dealId,
  name,
  token,
  wallet,
  escrowEth,
  escrowSol,
  escrowSepolia,
  feePercent,
  onError,
  onDone,
  onClose,
}: {
  dealId: number;
  name: string;
  token: string;
  wallet: WalletProps;
  escrowEth: string;
  escrowSol: string;
  escrowSepolia: string;
  feePercent: number;
  onError: (e: unknown) => void;
  onDone: () => void;
  onClose: () => void;
}) {
  const room = useQuery({
    queryKey: ["room", dealId],
    queryFn: () => api.getDealRoom({ deal_id: dealId }),
    refetchInterval: 3000,
  });
  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const msgCount = room.data?.messages.length ?? 0;

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [msgCount]);

  const send = useMutation({
    mutationFn: async () =>
      await api.sendMessage({
        deal_id: dealId,
        sender_name: name,
        body: draft,
        token,
      }),
    onSuccess: () => {
      setDraft("");
      onDone();
    },
    onError,
  });

  const aiReview = useMutation({
    mutationFn: async () => await api.aiAdminReview({ deal_id: dealId }),
    onSuccess: onDone,
    onError,
  });

  if (room.isPending) {
    return (
      <p className="mt-4 text-sm text-[var(--dim)]">Opening deal room…</p>
    );
  }
  if (room.error || !room.data) {
    return (
      <p className="mt-4 text-sm text-[var(--red)]">
        Failed to open the deal room.{" "}
        <button type="button" className="underline" onClick={onClose}>
          Back
        </button>
      </p>
    );
  }
  const { deal, listing, messages } = room.data;
  const closed =
    deal.status === "released" ||
    deal.status === "refunded" ||
    deal.status === "cancelled" ||
    deal.status === "compensated";

  return (
    <section className="mt-6 overflow-hidden rounded-xl border border-[var(--text)] bg-[var(--surface)] shadow-[0_16px_40px_rgba(35,35,35,0.12)]">
      <div className="flex items-start justify-between gap-3 border-b border-dashed border-[var(--border)] p-4 sm:p-5">
        <div>
          <p className="ap-mono text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--dim)]">
            Deal room #{deal.id} — {CATEGORY_LABEL[listing.category]}
          </p>
          <h3 className="mt-1 text-lg font-bold leading-snug">
            {listing.title}
          </h3>
          <p className="mono text-sm">
            {fmtNum(deal.price)} {deal.currency} · buyer {deal.buyer_name} ·
            seller {deal.seller_name}
          </p>
        </div>
        <button type="button" className={btnGhost} onClick={onClose}>
          Close
        </button>
      </div>

      <div className="grid gap-0 md:grid-cols-[1fr_320px]">
        <div className="flex min-h-0 flex-col">
          <div
            ref={scrollRef}
            className="max-h-[46vh] min-h-64 space-y-2 overflow-y-auto p-4"
            aria-label="Deal room chat"
          >
            {messages.map((m) => (
              <ChatBubble key={m.id} message={m} myName={name} />
            ))}
            {messages.length === 0 && (
              <p className="text-sm text-[var(--dim)]">
                No messages yet. Say hello to the other side to start
                coordinating the handover.
              </p>
            )}
          </div>
          <form
            className="flex gap-2 border-t border-[var(--border)] p-3"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              if (draft.trim()) send.mutate();
            }}
          >
            <input
              aria-label="Write a chat message"
              {...FIELDS.sendMessage.body}
              className={inputCls}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={
                closed
                  ? "This deal is closed"
                  : `Chat as ${name || "…"} — the buyer, seller & AI Admin are in this room`
              }
              disabled={closed}
            />
            <button
              type="submit"
              className={btnPrimary}
              disabled={closed || send.isPending || !draft.trim()}
            >
              Send
            </button>
          </form>
          <div className="border-t border-[var(--border)] px-3 py-2">
            <button
              type="button"
              className="text-sm font-bold text-[var(--amber)] disabled:opacity-50"
              disabled={aiReview.isPending}
              onClick={() => aiReview.mutate()}
            >
              {aiReview.isPending
                ? "AI Admin is verifying…"
                : "Ask the AI Admin to verify this deal"}
            </button>
            <p className="text-xs text-[var(--dim)]">
              The AI Admin reads the status, tx evidence, and chat, then posts
              its assessment + recommendation in the room. The AI never holds funds.
            </p>
          </div>
        </div>

        <EscrowPanel
          room={room.data}
          name={name}
          token={token}
          wallet={wallet}
          escrowEth={escrowEth}
          escrowSol={escrowSol}
          escrowSepolia={escrowSepolia}
          feePercent={feePercent}
          onError={onError}
          onDone={onDone}
        />
      </div>
    </section>
  );
}

function ChatBubble({
  message: m,
  myName,
}: {
  message: Room["messages"][number];
  myName: string;
}) {
  if (m.sender_role === "system") {
    return (
      <div className="rounded-lg border border-dashed border-[#b9b4a2] dark:border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-center">
        <p className="text-xs whitespace-pre-line text-[var(--dim)]">
          {m.body}
        </p>
        <p className="mt-0.5 text-[10px] text-[var(--dim)]">
          {fmtTime(m.created_at)}
        </p>
      </div>
    );
  }
  if (m.sender_role === "ai") {
    return (
      <div className="rounded-lg border border-[var(--text)] bg-[var(--surface)] px-3 py-2">
        <p className="ap-mono text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--amber)]">
          Admin AI · middleman
        </p>
        <p className="mt-1 text-sm whitespace-pre-line">{m.body}</p>
        <p className="mt-1 text-[10px] text-[var(--dim)]">
          {fmtTime(m.created_at)}
        </p>
      </div>
    );
  }
  const mine = m.sender_name === myName;
  return (
    <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[85%] rounded-lg px-3 py-2 ${
          mine
            ? "bg-[var(--panel)] text-[var(--panel-ink)]"
            : "border border-[var(--border)] bg-[var(--bg)]"
        }`}
      >
        <p className="text-[11px] font-bold opacity-80">
          {m.sender_name} · {m.sender_role === "buyer" ? "Buyer" : "Seller"}
        </p>
        <p className="text-sm whitespace-pre-line">{m.body}</p>
        <p className="mt-0.5 text-right text-[10px] opacity-70">
          {fmtTime(m.created_at)}
        </p>
      </div>
    </div>
  );
}

function EscrowPanel({
  room,
  name,
  token,
  wallet,
  escrowEth,
  escrowSol,
  escrowSepolia,
  feePercent,
  onError,
  onDone,
}: {
  room: Room;
  name: string;
  token: string;
  wallet: WalletProps;
  escrowEth: string;
  escrowSol: string;
  escrowSepolia: string;
  feePercent: number;
  onError: (e: unknown) => void;
  onDone: () => void;
}) {
  const { deal, listing } = room;
  const meta = STATUS_META[deal.status];
  const isPre = listing.category === "premarket";
  const isTestnetDeal = deal.payment_chain === "sepolia";
  const stepInfo = stepsFor(listing.category, deal.status);
  const isBuyer = name === deal.buyer_name;
  const isSeller = name === deal.seller_name;
  const [tx, setTx] = useState("");
  const [proof, setProof] = useState("");
  const [reason, setReason] = useState("");
  const [collTx, setCollTx] = useState("");
  const [fieldErr, setFieldErr] = useState("");
  const [tgeContract, setTgeContract] = useState("");
  const [tgeEvidence, setTgeEvidence] = useState("");
  const [recvWallet, setRecvWallet] = useState("");
  const [deadline, setDeadline] = useState("");

  const collateral = useMutation({
    mutationFn: async () =>
      await api.recordCollateral({
        deal_id: deal.id,
        actor_name: name,
        token,
        collateral_tx: collTx.trim(),
      }),
    onSuccess: () => {
      setFieldErr("");
      onDone();
    },
    onError,
  });

  const act = useMutation({
    mutationFn: async (input: {
      action: "mark_paid" | "mark_delivered" | "confirm_received" | "open_dispute" | "cancel" | "open_settlement";
      payment_tx?: string;
      delivery_proof?: string;
      dispute_reason?: string;
      token_contract?: string;
      tge_evidence?: string;
      buyer_receive_wallet?: string;
      delivery_deadline?: string;
    }) =>
      await api.dealAction({
        deal_id: deal.id,
        actor_name: name,
        token,
        action: input.action,
        payment_tx: input.payment_tx ?? "",
        delivery_proof: input.delivery_proof ?? "",
        dispute_reason: input.dispute_reason ?? "",
        token_contract: input.token_contract ?? "",
        tge_evidence: input.tge_evidence ?? "",
        buyer_receive_wallet: input.buyer_receive_wallet ?? "",
        delivery_deadline: input.delivery_deadline ?? "",
      }),
    onSuccess: () => {
      setFieldErr("");
      onDone();
    },
    onError,
  });

  return (
    <aside className="border-t border-[var(--border)] p-4 md:border-t-0 md:border-l">
      <p className="text-xs font-bold tracking-wide text-[var(--dim)]">
        ESCROW MULTISIG
      </p>
      <p
        className="mt-1 text-base font-extrabold"
        style={{ color: toneColor(meta.tone) }}
      >
        {meta.label}
      </p>
      {isTestnetDeal && (
        <p className="mt-2">
          <TestnetBadge />
        </p>
      )}

      <ol className="mt-3 space-y-1.5">
        {stepInfo.steps.map((s, i) => {
          const done = i < stepInfo.step || deal.status === "released";
          const current = i === stepInfo.step && deal.status !== "released";
          return (
            <li
              key={s}
              className={`flex items-center gap-2 text-sm ${
                done
                  ? "font-bold text-[var(--green)]"
                  : current
                    ? "font-bold text-[var(--amber)]"
                    : "text-[var(--dim)]"
              }`}
            >
              <span
                className={`mono flex h-5 w-5 items-center justify-center rounded-full border text-[11px] ${
                  done
                    ? "border-[var(--green)]"
                    : current
                      ? "border-[var(--amber)]"
                      : "border-[var(--border)]"
                }`}
              >
                {done ? "✓" : i + 1}
              </span>
              {s}
            </li>
          );
        })}
      </ol>

      <div className="mono mt-3 space-y-1 rounded-lg bg-[var(--surface2)] px-3 py-2 text-xs break-all">
        <p>
          <span className="text-[var(--dim)]">Escrow ETH (Ethereum):</span>{" "}
          {escrowEth || "not set yet — the admin sets it in the Admin web"}
        </p>
        <p>
          <span className="text-[var(--dim)]">Escrow SOL (Solana):</span>{" "}
          {escrowSol || "not set yet — the admin sets it in the Admin web"}
        </p>
        <p>
          <span className="text-[var(--dim)]">
            Escrow ETH (Sepolia testnet):
          </span>{" "}
          {escrowSepolia ||
            "not set yet — the admin sets it in the Admin web"}
        </p>
        <p>
          <span className="text-[var(--dim)]">Payment tx:</span>{" "}
          {deal.payment_tx ? (
            deal.payment_chain ? (
              <a
                href={explorerTxUrl(deal.payment_chain, deal.payment_tx)}
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
                {deal.payment_tx}
              </a>
            ) : (
              deal.payment_tx
            )
          ) : (
            "—"
          )}
        </p>
        {deal.total_amount > 0 && (
          <>
            <p>
              <span className="text-[var(--dim)]">Total paid:</span>{" "}
              {fmtNum(deal.total_amount)}{" "}
              {deal.payment_chain === "solana" ? "SOL" : "ETH"} (price{" "}
              {fmtNum(deal.payment_amount)} + fee {fmtNum(deal.fee_amount)} /{" "}
              {deal.fee_percent}%)
              {isTestnetDeal ? " · on Sepolia testnet" : ""}
            </p>
            {deal.payer_wallet && (
              <p>
                <span className="text-[var(--dim)]">From wallet:</span>{" "}
                {deal.payer_wallet}
              </p>
            )}
          </>
        )}
        {deal.payment_tx && (
          <p>
            <span className="text-[var(--dim)]">Payment verification:</span>{" "}
            {deal.payment_state === "pending"
              ? "PENDING — the admin has not verified this payment yet; the deal is not funded"
              : deal.payment_state === "rejected"
                ? `REJECTED by the admin${deal.payment_admin_note ? ` — ${deal.payment_admin_note}` : ""}`
                : `verified by the admin${deal.payment_confirmations > 0 ? ` · ${deal.payment_confirmations} confirmation(s)` : ""}`}
          </p>
        )}
        <p>
          <span className="text-[var(--dim)]">Delivery proof:</span>{" "}
          {deal.delivery_proof || "—"}
        </p>
        {isPre && (
          <>
            <p>
              <span className="text-[var(--dim)]">Token:</span>{" "}
              {listing.token_symbol || "—"} ·{" "}
              <span className="text-[var(--dim)]">Est. TGE:</span>{" "}
              {deal.tge_date || listing.est_tge || "—"}
            </p>
            <p>
              <span className="text-[var(--dim)]">Settlement chain:</span>{" "}
              {listing.chain || "—"}
            </p>
            <p>
              <span className="text-[var(--dim)]">Seller collateral:</span>{" "}
              {fmtNum(deal.collateral_amount)} {deal.collateral_currency}
              {deal.collateral_tx
                ? deal.collateral_state === "pending"
                  ? ` · recorded, tx ${deal.collateral_tx} — PENDING admin verification, not locked yet`
                  : ` · locked (admin verified${deal.collateral_confirmations > 0 ? `, ${deal.collateral_confirmations} confirmation(s)` : ""}), tx ${deal.collateral_tx}`
                : deal.collateral_state === "rejected"
                  ? ` · REJECTED by the admin${deal.collateral_admin_note ? ` — ${deal.collateral_admin_note}` : ""} — the seller must lock it again`
                  : " · not locked yet"}
            </p>
            <p>
              <span className="text-[var(--dim)]">Collateral coverage:</span>{" "}
              {collateralCoverage(
                deal.collateral_amount,
                deal.collateral_currency,
                deal.price,
                deal.currency,
              )}
            </p>
            {deal.token_contract && (
              <>
                <p>
                  <span className="text-[var(--dim)]">Token contract:</span>{" "}
                  {deal.token_contract}
                </p>
                <p>
                  <span className="text-[var(--dim)]">TGE evidence:</span>{" "}
                  {deal.tge_evidence || "—"}
                </p>
                <p>
                  <span className="text-[var(--dim)]">
                    Buyer receives at:
                  </span>{" "}
                  {deal.buyer_receive_wallet || "—"}
                </p>
                <p>
                  <span className="text-[var(--dim)]">
                    Delivery deadline:
                  </span>{" "}
                  {deal.delivery_deadline || "—"}
                </p>
              </>
            )}
          </>
        )}
        {deal.dispute_reason && (
          <p className="text-[var(--red)]">
            Dispute: {deal.dispute_reason}
          </p>
        )}
      </div>

      {listing.description && (
        <p className="mt-3 text-xs text-[var(--dim)]">
          Seller terms: {listing.description}
        </p>
      )}

      {fieldErr && (
        <p className="mt-2 text-sm font-semibold text-[var(--red)]">
          {fieldErr}
        </p>
      )}

      <div className="mt-3 space-y-2">
        {deal.status === "awaiting_payment" && isBuyer && (
          <WalletCheckout
            dealId={deal.id}
            price={deal.price}
            currency={deal.currency}
            buyerName={name}
            token={token}
            feePercent={feePercent}
            escrowEth={escrowEth}
            escrowSol={escrowSol}
            escrowSepolia={escrowSepolia}
            wallet={wallet}
            onError={onError}
            onPaid={onDone}
          />
        )}
        {deal.status === "awaiting_payment" && isBuyer && (
          <div className="border-t border-[var(--border)] pt-3">
            <label htmlFor="escrow-tx" className={labelCls}>
              Already transferred manually outside the app? Record the
              payment tx hash to the escrow wallet
            </label>
            <input
              id="escrow-tx"
              {...FIELDS.dealAction.payment_tx}
              className={`${inputCls} mono`}
              value={tx}
              onChange={(e) => setTx(e.target.value)}
              placeholder="paste the tx hash here"
            />
            <button
              type="button"
              className={`${btnPrimary} w-full`}
              disabled={act.isPending}
              onClick={() => {
                if (tx.trim().length < 4) {
                  setFieldErr("Paste the payment tx hash first.");
                  return;
                }
                act.mutate({ action: "mark_paid", payment_tx: tx.trim() });
              }}
            >
              Paid — submit for admin verification
            </button>
            <p className="mt-1 text-xs text-[var(--dim)]">
              Recording the tx does not fund the deal by itself. The admin
              verifies the recipient, asset, amount, chain and confirmations
              on-chain first; only then does the payment count as escrow
              funded. A tx hash can only be recorded once across all deals.
            </p>
          </div>
        )}
        {deal.status === "payment_review" && (
          <div className="border-t border-[var(--border)] pt-3">
            <p className="text-sm font-bold text-[var(--amber)]">
              Payment pending admin verification
            </p>
            <p className="mt-1 text-sm text-[var(--dim)]">
              Tx <span className="mono break-all">{deal.payment_tx}</span>{" "}
              is recorded. The admin is checking the recipient (escrow
              wallet), asset, amount, chain and confirmations on-chain.
              {isBuyer
                ? " Nothing else is needed from you unless the admin rejects the payment — then you pay again and record the new tx."
                : " Do not deliver anything yet — the deal is not funded until the payment is verified."}
            </p>
          </div>
        )}
        {deal.status === "collateral_review" && (
          <div className="border-t border-[var(--border)] pt-3">
            <p className="text-sm font-bold text-[var(--amber)]">
              Collateral pending admin verification
            </p>
            <p className="mt-1 text-sm text-[var(--dim)]">
              Collateral tx{" "}
              <span className="mono break-all">{deal.collateral_tx}</span>{" "}
              is recorded. The admin is checking the recipient (escrow
              wallet), asset, amount, chain and confirmations on-chain. The
              collateral only counts as locked — and the deal only moves to
              Awaiting TGE — once it is verified.
            </p>
          </div>
        )}
        {isPre && deal.status === "paid_escrow" && isSeller && (
          <div className="border-t border-[var(--border)] pt-3">
            {isTestnetDeal && (
              <p className="mb-2 flex flex-wrap items-center gap-2 text-xs leading-relaxed">
                <TestnetBadge />
                <span>
                  This deal was paid on Sepolia, so lock the collateral on
                  the Sepolia testnet too — send it to the Sepolia escrow
                  address:{" "}
                  <span className="mono break-all">
                    {escrowSepolia || "not set by admin yet"}
                  </span>
                </span>
              </p>
            )}
            <label htmlFor="escrow-collateral" className={labelCls}>
              Lock your seller collateral — transfer{" "}
              {fmtNum(deal.collateral_amount)} {deal.collateral_currency} to
              the escrow wallet, then record the tx hash
            </label>
            <input
              id="escrow-collateral"
              {...FIELDS.recordCollateral.collateral_tx}
              className={`${inputCls} mono`}
              value={collTx}
              onChange={(e) => setCollTx(e.target.value)}
              placeholder="paste the collateral tx hash here"
            />
            <button
              type="button"
              className={`${btnPrimary} mt-2 w-full`}
              disabled={collateral.isPending}
              onClick={() => {
                if (collTx.trim().length < 4) {
                  setFieldErr("Paste the collateral tx hash first.");
                  return;
                }
                collateral.mutate();
              }}
            >
              Record collateral — submit for admin verification
            </button>
            <p className="mt-1 text-xs text-[var(--dim)]">
              Recording the tx does not lock the collateral by itself: the
              admin verifies the recipient, asset, amount, chain and
              confirmations on-chain first, and only then does the deal
              move to Awaiting TGE. A tx hash can only be recorded once
              across all deals. The collateral stays in the multisig escrow
              wallet until settlement: released back to you with the payment
              after you deliver the token, or paid to the buyer as
              compensation if you fail to deliver.
            </p>
          </div>
        )}
        {isPre && deal.status === "paid_escrow" && isBuyer && (
          <p className="text-sm text-[var(--dim)]">
            Your payment is in escrow. Waiting for the seller to lock the
            collateral of {fmtNum(deal.collateral_amount)}{" "}
            {deal.collateral_currency}; then this deal waits for TGE (est.{" "}
            {deal.tge_date || "not stated"}).
          </p>
        )}
        {isPre && deal.status === "awaiting_tge" && (
          <div className="border-t border-[var(--border)] pt-3">
            <p className="text-sm text-[var(--dim)]">
              Payment and collateral are both verified and locked in escrow.
              Estimated TGE: {deal.tge_date || "not stated by the seller"}.
              Once the token is live, open the settlement window — it can
              only open with the full settlement record below, and the
              seller then delivers the token on{" "}
              {listing.chain || "the settlement chain"} to the buyer&apos;s
              receiving wallet by the deadline.
            </p>
            {(isBuyer || isSeller) && (
              <div className="mt-2 space-y-2">
                <div>
                  <label htmlFor="settle-contract" className={labelCls}>
                    Token contract address (proof of the TGE token)
                  </label>
                  <input
                    id="settle-contract"
                    {...FIELDS.dealAction.token_contract}
                    className={`${inputCls} mono`}
                    value={tgeContract}
                    onChange={(e) => setTgeContract(e.target.value)}
                    placeholder="paste the token contract / mint address"
                  />
                </div>
                <div>
                  <label htmlFor="settle-evidence" className={labelCls}>
                    TGE evidence (announcement / explorer link)
                  </label>
                  <input
                    id="settle-evidence"
                    {...FIELDS.dealAction.tge_evidence}
                    className={inputCls}
                    value={tgeEvidence}
                    onChange={(e) => setTgeEvidence(e.target.value)}
                    placeholder="link or note showing the token launched"
                  />
                </div>
                <div>
                  <label htmlFor="settle-wallet" className={labelCls}>
                    Buyer&apos;s receiving wallet (token is delivered here)
                  </label>
                  <input
                    id="settle-wallet"
                    {...FIELDS.dealAction.buyer_receive_wallet}
                    className={`${inputCls} mono`}
                    value={recvWallet}
                    onChange={(e) => setRecvWallet(e.target.value)}
                    placeholder="the buyer's wallet on the settlement chain"
                  />
                </div>
                <div>
                  <label htmlFor="settle-deadline" className={labelCls}>
                    Delivery deadline
                  </label>
                  <input
                    id="settle-deadline"
                    type="date"
                    {...FIELDS.dealAction.delivery_deadline}
                    className={inputCls}
                    value={deadline}
                    onChange={(e) => setDeadline(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className={`${btnPrimary} w-full`}
                  disabled={act.isPending}
                  onClick={() => {
                    if (tgeContract.trim().length < 8) {
                      setFieldErr("Enter the token contract address first.");
                      return;
                    }
                    if (tgeEvidence.trim().length < 4) {
                      setFieldErr("Enter the TGE evidence first.");
                      return;
                    }
                    if (recvWallet.trim().length < 8) {
                      setFieldErr("Enter the buyer's receiving wallet first.");
                      return;
                    }
                    if (!deadline) {
                      setFieldErr("Pick the delivery deadline first.");
                      return;
                    }
                    act.mutate({
                      action: "open_settlement",
                      token_contract: tgeContract.trim(),
                      tge_evidence: tgeEvidence.trim(),
                      buyer_receive_wallet: recvWallet.trim(),
                      delivery_deadline: deadline,
                    });
                  }}
                >
                  TGE reached — open settlement window
                </button>
              </div>
            )}
          </div>
        )}
        {isPre && deal.status === "settlement_window" && isBuyer && (
          <p className="text-sm text-[var(--dim)]">
            The settlement window is open. The seller must deliver the token
            to your receiving wallet{" "}
            <span className="mono break-all">
              {deal.buyer_receive_wallet || "—"}
            </span>{" "}
            by {deal.delivery_deadline || "the delivery deadline"} and
            record the delivery tx here. If the seller fails to deliver,
            open a dispute below — the admin can refund you and pay you the
            seller&apos;s collateral as compensation.
          </p>
        )}
        {isPre && deal.status === "settlement_window" && isSeller && (
          <p className="mb-2 text-sm text-[var(--dim)]">
            Deliver the token to the buyer&apos;s receiving wallet{" "}
            <span className="mono break-all">
              {deal.buyer_receive_wallet || "—"}
            </span>{" "}
            by {deal.delivery_deadline || "the delivery deadline"}, then
            record the delivery tx below.
          </p>
        )}
        {((deal.status === "paid_escrow" && !isPre) ||
          deal.status === "settlement_window") &&
          isSeller && (
          <>
            <label htmlFor="escrow-proof" className={labelCls}>
              {isPre
                ? "Token delivery proof (transfer tx hash on the settlement chain)"
                : "Asset delivery proof (tx hash / note)"}
            </label>
            <input
              id="escrow-proof"
              {...FIELDS.dealAction.delivery_proof}
              className={inputCls}
              value={proof}
              onChange={(e) => setProof(e.target.value)}
              placeholder={
                isPre
                  ? "e.g. token transfer tx hash to the buyer's wallet"
                  : "e.g. NFT transfer tx hash / account already handed over"
              }
            />
            <button
              type="button"
              className={`${btnPrimary} w-full`}
              disabled={act.isPending}
              onClick={() => {
                if (proof.trim().length < 3) {
                  setFieldErr("Enter the delivery proof first.");
                  return;
                }
                act.mutate({
                  action: "mark_delivered",
                  delivery_proof: proof.trim(),
                });
              }}
            >
              {isPre ? "Mark token as delivered" : "Mark asset as delivered"}
            </button>
          </>
        )}
        {deal.status === "delivered" && isBuyer && (
          <button
            type="button"
            className={`${btnPrimary} w-full`}
            disabled={act.isPending}
            onClick={() => act.mutate({ action: "confirm_received" })}
          >
            Confirm asset received
          </button>
        )}
        {deal.status === "confirmed" && (
          <p className="text-sm text-[var(--dim)]">
            Waiting for the release decision from the multisig owner (admin)
            in the Admin web. The transfer is sent manually from the multisig
            wallet once approved.
            {isPre
              ? " For this pre-market deal the release sends the payment AND the seller collateral to the seller."
              : ""}
          </p>
        )}
        {deal.status === "compensated" && (
          <p className="text-sm text-[var(--dim)]">
            This pre-market deal was closed as compensated: the buyer was
            refunded and paid the seller&apos;s collateral of{" "}
            {fmtNum(deal.collateral_amount)} {deal.collateral_currency}{" "}
            because the seller failed to deliver at settlement. Transfers are
            sent manually from the multisig escrow wallet.
          </p>
        )}

        {deal.status === "disputed" && (
          <p className="text-sm text-[var(--dim)]">
            This dispute is reviewed by the admin (multisig owner) in the
            Admin web. Funds stay locked in escrow until the admin decides
            release or refund.
          </p>
        )}

        {(deal.status === "payment_review" ||
          deal.status === "paid_escrow" ||
          deal.status === "collateral_review" ||
          deal.status === "delivered" ||
          deal.status === "confirmed" ||
          deal.status === "awaiting_tge" ||
          deal.status === "settlement_window") &&
          (isBuyer || isSeller) && (
            <div className="border-t border-[var(--border)] pt-3">
              <label htmlFor="dispute-reason" className={labelCls}>
                Something wrong? Open a dispute
              </label>
              <input
                id="dispute-reason"
                {...FIELDS.dealAction.dispute_reason}
                className={inputCls}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="describe the problem"
              />
              <button
                type="button"
                className={`${btnDanger} mt-2 w-full`}
                disabled={act.isPending}
                onClick={() => {
                  if (reason.trim().length < 5) {
                    setFieldErr("Write the dispute reason first (min. 5 characters).");
                    return;
                  }
                  act.mutate({
                    action: "open_dispute",
                    dispute_reason: reason.trim(),
                  });
                }}
              >
                Open dispute — funds stay locked
              </button>
            </div>
          )}

        {deal.status === "awaiting_payment" && (isBuyer || isSeller) && (
          <button
            type="button"
            className={`${btnGhost} w-full`}
            disabled={act.isPending}
            onClick={() => act.mutate({ action: "cancel" })}
          >
            Cancel deal
          </button>
        )}

        {!isBuyer && !isSeller && (
          <p className="text-xs text-[var(--dim)]">
            You are viewing this room as an observer (you are neither the
            buyer nor the seller of this deal). Deals created by signed-in
            accounts can only be acted on from that account — a matching
            nickname alone is not enough. Release and refund decisions are
            made by the admin in the Admin web.
          </p>
        )}
      </div>
    </aside>
  );
}

/* ---------- AI Help ----------
   Floating help assistant for buyers and sellers. Answers come from the
   aiHelp server action, which grounds them in the real deal/settings data;
   the panel itself never invents statuses, addresses, or fees. */
const HELP_TOPICS = [
  "How do I sign up or sign in?",
  "How do I create a listing?",
  "How does Buy Now work?",
  "How do I send an offer?",
  "How do I pay at checkout with ETH or SOL?",
  "How does the deal room and chat work?",
  "How does AI verification work?",
  "How do I open a dispute?",
  "When are funds released or refunded?",
  "How does Pre-Market (pre-TGE) trading work?",
] as const;

type HelpMsg = { role: "user" | "ai"; body: string };

function AiHelp({ page, dealId }: { page: string; dealId: number | null }) {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<HelpMsg[]>([]);
  const [draft, setDraft] = useState("");
  const [err, setErr] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [msgs.length, open]);

  const ask = useMutation({
    mutationFn: async (question: string) =>
      await api.aiHelp({ question, page, deal_id: dealId }),
    onSuccess: (r) => {
      setErr("");
      setMsgs((m) => [...m, { role: "ai", body: r.answer }]);
    },
    onError: (e) => {
      setErr(
        e instanceof Error
          ? e.message
          : "AI Help could not answer right now. Please try again.",
      );
    },
  });

  const send = (q: string) => {
    const question = q.trim();
    if (!question || ask.isPending) return;
    setMsgs((m) => [...m, { role: "user", body: question }]);
    setDraft("");
    ask.mutate(question);
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open AI Help"
        className="btn-dot ap-mono fixed right-4 bottom-6 z-40 inline-flex h-12 items-center gap-2 rounded-lg bg-[var(--panel)] px-5 text-xs font-bold uppercase tracking-wider text-[var(--panel-ink)] shadow-lg transition-transform duration-300 hover:scale-[1.03]"
      >
        AI Help
      </button>
    );
  }

  return (
    <section
      aria-label="AI Help"
      className="fixed right-4 bottom-6 z-40 flex max-h-[78vh] w-[calc(100vw-2rem)] max-w-sm flex-col rounded-lg border border-[var(--text)] bg-[var(--surface)] shadow-2xl"
    >
      <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] p-4">
        <div>
          <p className="ap-mono text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--amber)]">
            AI Help
          </p>
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            How-to answers for buyers &amp; sellers, based on your current
            screen{dealId ? ` and deal #${dealId}` : ""}. Fund decisions stay
            with the human admin.
          </p>
        </div>
        <button
          type="button"
          className={btnGhost}
          onClick={() => setOpen(false)}
          aria-label="Close AI Help"
        >
          Close
        </button>
      </div>

      <div
        ref={scrollRef}
        className="min-h-40 flex-1 space-y-2 overflow-y-auto p-3"
        aria-label="AI Help conversation"
      >
        {msgs.length === 0 && (
          <p className="text-sm text-[var(--dim)]">
            Ask anything about using Polaris OTC — or tap a topic below.
          </p>
        )}
        {msgs.map((m, i) => (
          <div
            key={i}
            className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
          >
            <div
              className={`max-w-[88%] rounded-lg px-3 py-2 ${
                m.role === "user"
                  ? "bg-[var(--panel)] text-[var(--panel-ink)]"
                  : "border border-[var(--border)] bg-[var(--bg)]"
              }`}
            >
              {m.role === "ai" && (
                <p className="ap-mono text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--amber)]">
                  AI Help
                </p>
              )}
              <p className="text-sm whitespace-pre-line">{m.body}</p>
            </div>
          </div>
        ))}
        {ask.isPending && (
          <p className="text-sm text-[var(--dim)]">AI Help is thinking…</p>
        )}
        {err && <p className="text-sm font-semibold text-[var(--red)]">{err}</p>}
      </div>

      <div className="border-t border-[var(--border)] p-3">
        <div className="flex flex-wrap gap-1.5">
          {HELP_TOPICS.map((t) => (
            <button
              key={t}
              type="button"
              disabled={ask.isPending}
              onClick={() => send(t)}
              className="rounded-full border border-[var(--border)] px-2.5 py-1 text-[11px] font-semibold text-[var(--dim)] transition-colors hover:border-[var(--text)] hover:text-[var(--text)] disabled:opacity-50"
            >
              {t.replace("How do I ", "").replace("How does ", "").replace(/\?$/, "")}
            </button>
          ))}
        </div>
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            send(draft);
          }}
        >
          <input
            aria-label="Ask AI Help a question"
            {...FIELDS.aiHelp.question}
            className={inputCls}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Ask about listings, checkout, disputes…"
          />
          <button
            type="submit"
            className={btnPrimary}
            disabled={ask.isPending || !draft.trim()}
          >
            Ask
          </button>
        </form>
      </div>
    </section>
  );
}
