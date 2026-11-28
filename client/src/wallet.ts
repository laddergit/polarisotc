// Helper wallet browser: EVM (MetaMask dkk via EIP-1193) untuk pembayaran
// ETH di Ethereum mainnet atau testnet Sepolia (mode coba alur), dan
// Solana (Phantom via window.solana) untuk pembayaran SOL di Solana
// mainnet. Tidak ada smart contract escrow: pembayaran adalah transfer
// biasa ke alamat wallet escrow multisig yang diatur admin (alamat
// Sepolia terpisah dari mainnet), dan aplikasi hanya mencatat tx hash-nya.

import {
Connection,
PublicKey,
SystemProgram,
Transaction,
} from "@solana/web3.js";

export type PayChain = "ethereum" | "solana";

// EVM network an ETH payment runs on: Ethereum mainnet (real funds) or
// the Sepolia testnet (chain 11155111, test funds only) for trying the
// full flow end-to-end.
export type EthNetwork = "mainnet" | "sepolia";

export const SEPOLIA_CHAIN_ID = 11155111;
const SEPOLIA_CHAIN_ID_HEX = "0xaa36a7";

interface Eip1193Provider {
  request: (args: { method: string; params?: unknown }) => Promise<unknown>;
}

interface SolanaProvider {
  isPhantom?: boolean;
  publicKey?: { toString(): string } | null;
  connect: () => Promise<{ publicKey: { toString(): string } }>;
  signAndSendTransaction: (
    tx: Transaction,
  ) => Promise<{ signature: string }>;
}

declare global {
  interface Window {
    ethereum?: Eip1193Provider;
    solana?: SolanaProvider;
  }
}

export function shortAddr(addr: string): string {
  if (addr.length <= 14) return addr;
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

export function explorerTxUrl(
  chain: PayChain | "sepolia",
  tx: string,
): string {
  if (chain === "sepolia") return `https://sepolia.etherscan.io/tx/${tx}`;
  return chain === "ethereum"
    ? `https://etherscan.io/tx/${tx}`
    : `https://solscan.io/tx/${tx}`;
}

function errMsg(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (
    typeof e === "object" &&
    e !== null &&
    "message" in e &&
    typeof (e as { message: unknown }).message === "string"
  ) {
    return (e as { message: string }).message;
  }
  return "The wallet request failed or was rejected.";
}

// ---------- EVM / ETH ----------

function getEvm(): Eip1193Provider {
  if (typeof window === "undefined" || !window.ethereum) {
    throw new Error(
      "No EVM wallet detected. Install MetaMask (or another EVM wallet) to pay with ETH.",
    );
  }
  return window.ethereum;
}

export async function connectEvm(
  network: EthNetwork = "mainnet",
): Promise<string> {
  const eth = getEvm();
  const accounts = (await eth.request({
    method: "eth_requestAccounts",
  })) as string[];
  const account = accounts[0];
  if (!account) throw new Error("No wallet account was selected.");
  await ensureEthNetwork(eth, network);
  return account;
}

// Asks the wallet to switch to the network the payment runs on. For
// Sepolia, if the wallet does not know the chain yet (error 4902), the
// chain is added with its public parameters first, then the switch is
// retried once.
async function ensureEthNetwork(
  eth: Eip1193Provider,
  network: EthNetwork,
): Promise<void> {
  const target = network === "sepolia" ? SEPOLIA_CHAIN_ID_HEX : "0x1";
  const chainId = (await eth.request({ method: "eth_chainId" })) as string;
  if (chainId === target) return;
  try {
    await eth.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: target }],
    });
    return;
  } catch (e) {
    const code =
      typeof e === "object" && e !== null && "code" in e
        ? (e as { code: unknown }).code
        : undefined;
    if (network === "sepolia" && code === 4902) {
      try {
        await eth.request({
          method: "wallet_addEthereumChain",
          params: [
            {
              chainId: SEPOLIA_CHAIN_ID_HEX,
              chainName: "Sepolia",
              nativeCurrency: { name: "Sepolia Ether", symbol: "ETH", decimals: 18 },
              rpcUrls: ["https://rpc.sepolia.org"],
              blockExplorerUrls: ["https://sepolia.etherscan.io"],
            },
          ],
        });
        const after = (await eth.request({
          method: "eth_chainId",
        })) as string;
        if (after === target) return;
        await eth.request({
          method: "wallet_switchEthereumChain",
          params: [{ chainId: target }],
        });
        return;
      } catch {
        // fall through to the network error below
      }
    }
    throw new Error(
      network === "sepolia"
        ? "This payment runs on the Sepolia testnet (chain 11155111). Switch your wallet to Sepolia first, then try again."
        : "ETH payments run on Ethereum mainnet. Switch your wallet to Ethereum mainnet first, then try again.",
    );
  }
}

function ethToWeiHex(amount: number): string {
  const fixed = amount.toFixed(8);
  const [intPart = "0", fracPart = ""] = fixed.split(".");
  const fracPadded = (fracPart + "0".repeat(18)).slice(0, 18);
  const wei = BigInt(intPart) * 10n ** 18n + BigInt(fracPadded || "0");
  return `0x${wei.toString(16)}`;
}

export async function simulateEthPayment(
  from: string,
  to: string,
  totalAmount: number,
  network: EthNetwork = "mainnet",
): Promise<void> {
  const eth = getEvm();
  await ensureEthNetwork(eth, network);
  try {
    await eth.request({
      method: "eth_call",
      params: [{ from, to, value: ethToWeiHex(totalAmount) }, "latest"],
    });
  } catch (e) {
    throw new Error(`Transaction simulation failed: ${errMsg(e)}`);
  }
}

export async function sendEthPayment(
  from: string,
  to: string,
  totalAmount: number,
  network: EthNetwork = "mainnet",
): Promise<string> {
  const eth = getEvm();
  await ensureEthNetwork(eth, network);
  const hash = (await eth.request({
    method: "eth_sendTransaction",
    params: [{ from, to, value: ethToWeiHex(totalAmount) }],
  })) as string;
  if (!hash) throw new Error("The wallet did not return a tx hash.");
  return hash;
}

// ---------- Solana / SOL ----------

const SOLANA_RPC = "https://api.mainnet-beta.solana.com";

function getSolana(): SolanaProvider {
  if (typeof window === "undefined" || !window.solana) {
    throw new Error(
      "No Solana wallet detected. Install Phantom (or another Solana wallet) to pay with SOL.",
    );
  }
  return window.solana;
}

export async function connectSolana(): Promise<string> {
  const sol = getSolana();
  const res = await sol.connect();
  const key = res.publicKey?.toString() ?? sol.publicKey?.toString() ?? "";
  if (!key) throw new Error("No Solana wallet account was selected.");
  return key;
}

async function buildSolTransfer(
  fromAddress: string,
  toAddress: string,
  totalAmount: number,
): Promise<{ connection: Connection; tx: Transaction }> {
  const connection = new Connection(SOLANA_RPC, "confirmed");
  const from = new PublicKey(fromAddress);
  const to = new PublicKey(toAddress);
  const lamports = Math.round(totalAmount * 1_000_000_000);
  if (lamports <= 0) throw new Error("Invalid SOL amount.");
  const tx = new Transaction().add(
    SystemProgram.transfer({ fromPubkey: from, toPubkey: to, lamports }),
  );
  tx.feePayer = from;
  const latest = await connection.getLatestBlockhash("confirmed");
  tx.recentBlockhash = latest.blockhash;
  return { connection, tx };
}

export async function simulateSolPayment(
  fromAddress: string,
  toAddress: string,
  totalAmount: number,
): Promise<void> {
  const { connection, tx } = await buildSolTransfer(
    fromAddress,
    toAddress,
    totalAmount,
  );
  const sim = await connection.simulateTransaction(tx);
  if (sim.value.err) {
    throw new Error(
      `Transaction simulation failed: ${JSON.stringify(sim.value.err)}`,
    );
  }
}

export async function sendSolPayment(
  fromAddress: string,
  toAddress: string,
  totalAmount: number,
): Promise<string> {
  const sol = getSolana();
  const { tx } = await buildSolTransfer(fromAddress, toAddress, totalAmount);
  const { signature } = await sol.signAndSendTransaction(tx);
  if (!signature) throw new Error("The wallet did not return a tx signature.");
  return signature;
}
