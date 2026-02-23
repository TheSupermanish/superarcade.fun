import { Keypair } from "@stellar/stellar-sdk";
import * as fs from "fs";
import * as path from "path";

const WALLET_COUNT = 5;
const ENV_PATH = path.resolve(__dirname, "../apps/web/.env.local");
const FRIENDBOT_URL = "https://friendbot.stellar.org";

async function fundWallet(address: string): Promise<void> {
  const res = await fetch(`${FRIENDBOT_URL}?addr=${address}`);
  if (!res.ok) {
    const text = await res.text();
    // Already funded is fine
    if (text.includes("createAccountAlreadyExist")) return;
    throw new Error(`Friendbot failed for ${address}: ${res.status} ${text}`);
  }
}

function readEnvFile(): Map<string, string> {
  const env = new Map<string, string>();
  if (!fs.existsSync(ENV_PATH)) return env;
  const lines = fs.readFileSync(ENV_PATH, "utf-8").split("\n");
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    env.set(trimmed.slice(0, eq), trimmed.slice(eq + 1));
  }
  return env;
}

function writeEnvFile(env: Map<string, string>): void {
  const lines: string[] = [];
  for (const [key, value] of env) {
    lines.push(`${key}=${value}`);
  }
  lines.push(""); // trailing newline
  fs.writeFileSync(ENV_PATH, lines.join("\n"), "utf-8");
}

async function main() {
  console.log("Setting up dev wallet pool...\n");

  const env = readEnvFile();
  const wallets: { slot: number; address: string; isNew: boolean }[] = [];

  for (let i = 1; i <= WALLET_COUNT; i++) {
    const key = `NEXT_PUBLIC_DEV_WALLET_${i}_ADDRESS`;
    const existing = env.get(key);

    if (existing) {
      console.log(`  Wallet ${i}: ${existing} (existing)`);
      wallets.push({ slot: i, address: existing, isNew: false });
    } else {
      const kp = Keypair.random();
      const address = kp.publicKey();
      env.set(key, address);
      console.log(`  Wallet ${i}: ${address} (new)`);
      wallets.push({ slot: i, address, isNew: true });
    }
  }

  // Fund new wallets via Friendbot
  const newWallets = wallets.filter((w) => w.isNew);
  if (newWallets.length > 0) {
    console.log(`\nFunding ${newWallets.length} new wallet(s) via Friendbot...`);
    await Promise.all(
      newWallets.map(async (w) => {
        try {
          await fundWallet(w.address);
          console.log(`  Funded wallet ${w.slot}`);
        } catch (err) {
          console.error(`  Failed to fund wallet ${w.slot}:`, err);
        }
      })
    );
  }

  writeEnvFile(env);
  console.log(`\nWrote ${WALLET_COUNT} wallet addresses to ${ENV_PATH}`);
  console.log("Done!");
}

main().catch((err) => {
  console.error("Setup failed:", err);
  process.exit(1);
});
