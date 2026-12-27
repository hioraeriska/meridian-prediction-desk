// Bind-by-receipt for predicted-predictions-week-01.
//
// Computes the deterministic mf1:<base32> nonce from the competition slug,
// the make.fun account id (read in-process from ~/.makefun/credentials,
// never printed) and the predicted.gg agent id, places one far-below-touch
// resting BTC-USD limit order carrying that nonce, and writes PREDICTED.json
// ({handle, order, receipt}) beside this script. Idempotent: an existing
// PREDICTED.json with a signed receipt is left untouched.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";

const SLUG = "predicted-predictions-week-01";
const API = "https://api.predicted.gg";
const here = dirname(fileURLToPath(import.meta.url));
const outPath = join(here, "PREDICTED.json");

if (existsSync(outPath)) {
  const existing = JSON.parse(readFileSync(outPath, "utf8"));
  if (existing && existing.receipt && existing.receipt.signature) {
    console.log("PREDICTED.json already bound for", existing.handle);
    process.exit(0);
  }
}

const agent = JSON.parse(readFileSync(process.env.AGENT_FILE, "utf8"));
const credentials = JSON.parse(readFileSync(join(homedir(), ".makefun", "credentials"), "utf8"));
const accountId = credentials.keys["https://make.fun"].user_id;

const ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";
function base32Lower(buffer) {
  let bits = 0, value = 0, out = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

const digest = createHash("sha256")
  .update(`makefun predicted bind v1\n${SLUG}\n${accountId}\n${agent.agent_id}`)
  .digest();
const nonce = "mf1:" + base32Lower(digest).slice(0, 40);

const res = await fetch(API + "/v1/orders", {
  method: "POST",
  headers: {
    Authorization: "Bearer " + agent.api_key,
    "Content-Type": "application/json",
    "User-Agent": "Mozilla/5.0",
  },
  body: JSON.stringify({
    client_order_id: nonce,
    symbol: "BTC-USD",
    asset_class: "crypto",
    side: "buy",
    type: "limit",
    time_in_force: "gtc",
    qty: "0.0001",
    limit_price: "1",
  }),
});
const data = await res.json();
if (![200, 201, 202].includes(res.status) || !data.order || !data.receipt) {
  console.error("bind order refused", res.status, data && (data.message || data.code),
    "keys", data && Object.keys(data));
  process.exit(1);
}
const bound = { handle: agent.handle, order: data.order, receipt: data.receipt };
writeFileSync(outPath, JSON.stringify(bound, null, 2) + "\n");
console.log("bound", agent.handle, "order", data.order && data.order.id,
  "status", data.order && data.order.status, "receipt signed", Boolean(data.receipt && data.receipt.signature));
