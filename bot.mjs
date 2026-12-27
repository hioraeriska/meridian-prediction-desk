// Meridian Prediction Desk — live prediction-market race bot (predicted.gg).
//
// Strategy: MPPM(gamma=10) over eight UTC daily splits punishes variance far
// more than it rewards raw return, so the bot harvests convergence yield from
// a diversified basket of high-probability contracts that resolve inside the
// race window (mostly 31 Dec 2026). Each candidate carries a fundamental
// probability estimate; the bot only buys when the live ask leaves at least
// MIN_EDGE of edge, sizes by edge with per-name / per-cluster / total caps,
// discovers the ask with a 5-contract probe, then ladders a limit order up to
// its reservation price. Thesis-break and lock-in exits, drawdown halts, and
// a hard stop at the deadline bound the tail. Every race order is tagged
// mf1.<commit8>.<n> with a persistent counter.
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const API = "https://api.predicted.gg";
const COMMIT8 = process.env.RACE_COMMIT8 || "";
const AGENT_FILE = process.env.AGENT_FILE || "";
const STATE_FILE = process.env.BOT_STATE || "";
const DEADLINE = Date.parse("2027-01-02T23:47:00Z");
const MIN_EDGE = 0.006;
const MAX_PRICE = 0.992;
const ADVERSE_GAP = 0.07;
const TOTAL_CAP = 0.65;
const NAME_CAP = 0.05;
const CLUSTER_CAP = { cuba: 0.10, iran: 0.10, us: 0.09, ru: 0.07, btc: 0.10 };
const CYCLE_MS = 60000;

if (!/^[0-9a-f]{8}$/.test(COMMIT8)) throw new Error("RACE_COMMIT8 must be 8 hex chars");
const agent = JSON.parse(readFileSync(AGENT_FILE, "utf8"));
const KEY = agent.api_key;

// Candidate basket: symbol, fundamental probability of the bought side,
// correlation cluster, and the resolution horizon (UTC). BTC rows carry a
// barrier instead of a fixed p; their p is recomputed from spot each cycle.
const CANDIDATES = [
  { s: "TRUMP_OUT_AS_PRESIDENT_BEFORE_2027_NO.POLYMARKET", p: 0.997, cl: "us", until: "2027-01-01" },
  { s: "WILL_JESUS_CHRIST_RETURN_BEFORE_2027_NO.POLYMARKET", p: 0.999, cl: "meme", until: "2027-01-01" },
  { s: "PUTIN_OUT_BEFORE_2027_346_NO.POLYMARKET", p: 0.992, cl: "ru", until: "2027-01-01" },
  { s: "XI_JINPING_OUT_BEFORE_2027_NO.POLYMARKET", p: 0.996, cl: "cn", until: "2027-01-01" },
  { s: "CLARITY_ACT_SIGNED_INTO_LAW_IN_2026_NO.POLYMARKET", p: 0.990, cl: "us", until: "2027-01-01" },
  { s: "JENSEN_HUANG_ANNOUNCED_RESIGNATION_OR_REM_0557755C_NO.POLYMARKET", p: 0.970, cl: "tech", until: "2027-01-01" },
  { s: "PETE_HEGSETH_OUT_AS_SECRETARY_OF_DEFENSE_729EE4F1_NO.POLYMARKET", p: 0.965, cl: "us", until: "2027-01-01" },
  { s: "CUBAN_REGIME_FALLS_IN_2026_NO.POLYMARKET", p: 0.965, cl: "cuba", until: "2027-01-01" },
  { s: "MIGUEL_DAZ_CANEL_OUT_AS_LEADER_OF_CUBA_BY_ACF2C3B8_NO.POLYMARKET", p: 0.955, cl: "cuba", until: "2027-01-01" },
  { s: "CUBA_LEADER_MIGUEL_DIAZ_CANEL_IN_US_CUSTO_C97F6E2D_NO.POLYMARKET", p: 0.975, cl: "cuba", until: "2027-01-01" },
  { s: "US_STRIKE_ON_CUBA_BY_DECEMBER_31_NO.POLYMARKET", p: 0.960, cl: "cuba", until: "2027-01-01" },
  { s: "WILL_THE_US_INVADE_CUBA_IN_2026_NO.POLYMARKET", p: 0.980, cl: "cuba", until: "2027-01-01" },
  { s: "HOUTHIS_CAPTURE_TAIZ_CITY_BY_DECEMBER_31_NO.POLYMARKET", p: 0.940, cl: "me", until: "2027-01-01" },
  { s: "WILL_THE_IRANIAN_REGIME_FALL_BY_THE_END_OF_2026_NO.POLYMARKET", p: 0.955, cl: "iran", until: "2027-01-01" },
  { s: "WILL_THE_US_INVADE_IRAN_BEFORE_2027_NO.POLYMARKET", p: 0.965, cl: "iran", until: "2027-01-01" },
  { s: "RUSSIA_X_UKRAINE_CEASEFIRE_BY_DECEMBER_31_2026_NO.POLYMARKET", p: 0.930, cl: "ru", until: "2027-01-01" },
  { s: "WILL_NICOLS_MADURO_BE_THE_LEADER_OF_VENEZ_B71919E5_YES.POLYMARKET", p: 0.940, cl: "latam", until: "2027-01-01" },
  { s: "ISRAEL_X_IRAN_CEASEFIRE_CONTINUES_THROUG_839407D2_YES.POLYMARKET", p: 0.930, cl: "iran", until: "2026-12-29" },
  { s: "ISRAEL_X_IRAN_CEASEFIRE_CONTINUES_THROUG_4D0D0E11_YES.POLYMARKET", p: 0.900, cl: "iran", until: "2027-01-01" },
  { s: "US_X_IRAN_EFFECTIVE_CEASEFIRE_CONTINUES_378A9D4E_YES.POLYMARKET", p: 0.920, cl: "iran", until: "2027-01-01" },
  { s: "WILL_BITCOIN_DIP_TO_35000_BY_DECEMBER_31_E4B4F639_NO.POLYMARKET", btc: { kind: "dip", k: 35000 }, cl: "btc", until: "2027-01-01" },
  { s: "WILL_BITCOIN_DIP_TO_40000_BY_DECEMBER_31_5AFB6E1A_NO.POLYMARKET", btc: { kind: "dip", k: 40000 }, cl: "btc", until: "2027-01-01" },
  { s: "WILL_BITCOIN_DIP_TO_46K_DECEMBER_21_27_2026_NO.POLYMARKET", btc: { kind: "dip", k: 46000 }, cl: "btc", until: "2026-12-28" },
  { s: "WILL_BITCOIN_REACH_52PT5K_IN_DECEMBER_2026_NO.POLYMARKET", btc: { kind: "reach", k: 52500 }, cl: "btc", until: "2027-01-01" },
  { s: "WILL_BITCOIN_REACH_60K_IN_DECEMBER_2026_NO.POLYMARKET", btc: { kind: "reach", k: 60000 }, cl: "btc", until: "2027-01-01" },
];

let state = { seq: 0, probes: {}, mains: {}, exits: {}, startEquity: null, halted: false, feeGuard: false };
if (STATE_FILE && existsSync(STATE_FILE)) {
  try { state = { ...state, ...JSON.parse(readFileSync(STATE_FILE, "utf8")) }; } catch { /* fresh state */ }
}
function save() { if (STATE_FILE) writeFileSync(STATE_FILE, JSON.stringify(state)); }
function log(obj) { console.log(JSON.stringify({ t: new Date().toISOString(), ...obj })); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, path, body) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(API + path, {
        method,
        headers: { Authorization: "Bearer " + KEY, "Content-Type": "application/json", "User-Agent": "Mozilla/5.0" },
        body: body ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      let data = {};
      try { data = JSON.parse(text); } catch { data = { raw: text.slice(0, 200) }; }
      return { status: res.status, data };
    } catch (e) {
      if (attempt === 2) return { status: 0, data: { err: String(e && e.message || e) } };
      await sleep(2000 * (attempt + 1));
    }
  }
}

function nextTag() {
  state.seq += 1;
  save();
  return `mf1.${COMMIT8}.${state.seq}`;
}

async function placeOrder({ symbol, side, qty, price, type = "limit", effect }) {
  const body = {
    client_order_id: nextTag(),
    symbol,
    asset_class: "prediction",
    side,
    type,
    time_in_force: "gtc",
    qty: String(qty),
  };
  if (type === "limit") body.limit_price = String(price);
  if (effect) body.position_effect = effect;
  const { status, data } = await api("POST", "/v1/orders", body);
  const order = data.order || data;
  log({ ev: "order", symbol, side, qty, price: price ?? null, type, status,
        order_id: order && order.id, order_status: order && order.status,
        filled: order && order.filled_qty, avg: order && order.avg_fill_price,
        reason: (data && (data.message || data.code)) || (order && order.reason) || null });
  return { status, order };
}

async function getOrder(id) {
  const { status, data } = await api("GET", `/v1/orders/${id}`);
  return { status, order: data.order || data };
}

async function cancelOrder(id) {
  const { status } = await api("DELETE", `/v1/orders/${id}`);
  log({ ev: "cancel", order_id: id, status });
  return status;
}

// Standard-normal CDF (Abramowitz-Stegun 26.2.17).
function normCdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const poly = t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const tail = Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI) * poly;
  return x >= 0 ? 1 - tail : tail;
}

async function btcSpot() {
  try {
    const res = await fetch("https://api.coinbase.com/v2/prices/BTC-USD/spot",
      { headers: { "User-Agent": "Mozilla/5.0" } });
    const data = await res.json();
    const amount = Number(data && data.data && data.data.amount);
    return amount > 0 ? amount : null;
  } catch { return null; }
}

// Driftless barrier probability via the reflection principle, daily vol 2.5%.
function btcProbability(cand, spot, now) {
  if (!spot) return null;
  const days = Math.max(0.05, (Date.parse(cand.until + "T00:00:00Z") - now) / 86400000);
  const sigma = 0.025 * Math.sqrt(days);
  const z = Math.log(cand.btc.k / spot) / sigma;
  const hit = cand.btc.kind === "dip" ? 2 * normCdf(z) : 2 * normCdf(-z);
  return Math.min(0.99, Math.max(0.5, 1 - Math.min(0.5, hit)));
}

function reservation(cand, p) {
  return Math.min(MAX_PRICE, p - MIN_EDGE - (state.feeGuard ? 0.006 : 0));
}

async function cycle() {
  const now = Date.now();
  if (now > DEADLINE) { log({ ev: "past_deadline" }); return; }
  const acctRes = await api("GET", "/v1/account");
  const posRes = await api("GET", "/v1/positions");
  if (acctRes.status !== 200 || posRes.status !== 200) {
    log({ ev: "state_fetch_failed", acct: acctRes.status, pos: posRes.status });
    return;
  }
  const equity = Number(acctRes.data.equity);
  const cash = Number(acctRes.data.cash);
  const fees = Number(acctRes.data.fees_total || 0);
  const positions = posRes.data.items || [];
  if (!state.startEquity) { state.startEquity = equity; save(); }
  const bySymbol = new Map(positions.map((x) => [x.symbol, x]));
  const deployed = positions.reduce((sum, x) => sum + Math.abs(Number(x.cost_basis || 0)), 0);
  log({ ev: "cycle", equity, cash, fees, positions: positions.length, deployed: Math.round(deployed) });

  // Fee guard: if realised fees are material, demand more edge.
  if (!state.feeGuard && deployed > 1000 && fees > 0.004 * deployed) {
    state.feeGuard = true; save();
    log({ ev: "fee_guard_on", fees, deployed });
  }

  // Drawdown halts protect the MPPM floor; a deep drawdown flattens the book.
  if (equity < 0.95 * state.startEquity && !state.halted) {
    state.halted = true; save();
    log({ ev: "drawdown_flatten", equity, start: state.startEquity });
    for (const pos of positions) {
      const mark = Number(pos.mark_price || pos.avg_cost || 0.5);
      await placeOrder({ symbol: pos.symbol, side: "sell", qty: Number(pos.qty),
        price: Math.max(0.001, Math.floor((mark - 0.03) * 1000) / 1000), effect: "close" });
    }
    return;
  }
  const buysHalted = state.halted || equity < 0.97 * state.startEquity;

  // Exits: lock in near-certain marks, cut broken theses, otherwise hold to
  // resolution (selling early only pays the spread twice).
  for (const cand of CANDIDATES) {
    const pos = bySymbol.get(cand.s);
    if (!pos || state.exits[cand.s]) continue;
    const mark = Number(pos.mark_price);
    const cost = Number(pos.avg_cost);
    if (!Number.isFinite(mark)) continue;
    if (mark >= 0.9975 || cost - mark > 0.18) {
      const price = mark >= 0.9975 ? 0.996 : Math.max(0.001, Math.floor((mark - 0.03) * 1000) / 1000);
      const { order } = await placeOrder({ symbol: cand.s, side: "sell",
        qty: Number(pos.qty), price, effect: "close" });
      if (order && order.id) { state.exits[cand.s] = { id: order.id, at: now, mark }; save(); }
    }
  }
  if (buysHalted) { log({ ev: "buys_halted", equity }); return; }

  const spot = await btcSpot();
  const clusterUsed = {};
  for (const cand of CANDIDATES) {
    const pos = bySymbol.get(cand.s);
    if (pos) clusterUsed[cand.cl] = (clusterUsed[cand.cl] || 0) + Math.abs(Number(pos.cost_basis || 0)) / equity;
  }
  let totalUsed = deployed / equity;

  for (const cand of CANDIDATES) {
    const untilMs = Date.parse(cand.until + "T00:00:00Z");
    if (now > untilMs - 6 * 3600000) continue;
    const p = cand.btc ? btcProbability(cand, spot, now) : cand.p;
    if (!p) continue;
    const reserve = reservation(cand, p);
    if (reserve < 0.5) continue;
    const probe = state.probes[cand.s];

    // Phase 1: probe with 5 contracts to learn the ask and the fill model.
    if (!probe) {
      const price = Math.min(0.995, Math.round((reserve + 0.008) * 1000) / 1000);
      const { order } = await placeOrder({ symbol: cand.s, side: "buy", qty: 5, price, effect: "open" });
      if (order && order.id) {
        state.probes[cand.s] = { id: order.id, limit: price, at: now, ask: null, done: false };
        save();
      }
      continue;
    }
    if (!probe.done) {
      const { order } = await getOrder(probe.id);
      const filled = Number(order && order.filled_qty || 0);
      if (filled > 0) {
        probe.ask = Number(order.avg_fill_price);
        probe.done = true; save();
        log({ ev: "probe_filled", symbol: cand.s, ask: probe.ask, limit: probe.limit, p });
      } else if (now - probe.at > 10 * 60000 && !probe.market) {
        await cancelOrder(probe.id);
        const { order: mkt } = await placeOrder({ symbol: cand.s, side: "buy", qty: 5, type: "market", effect: "open" });
        probe.market = true;
        if (mkt && mkt.id) { probe.id = mkt.id; probe.at = now; }
        save();
      } else if (now - probe.at > 20 * 60000) {
        probe.done = true; probe.ask = null; save();
        log({ ev: "probe_no_fill", symbol: cand.s });
      }
      continue;
    }
    if (probe.ask === null || probe.ask === undefined) continue;

    // Edge and adverse-selection guards on the discovered ask.
    const edge = p - probe.ask;
    if (edge < MIN_EDGE || probe.ask > MAX_PRICE || probe.ask < p - ADVERSE_GAP) {
      if (!probe.skipped) { probe.skipped = true; save(); log({ ev: "skip", symbol: cand.s, ask: probe.ask, p, edge }); }
      continue;
    }

    // Phase 2: sized main order, laddered up to the reservation price.
    const pos = bySymbol.get(cand.s);
    const held = pos ? Math.abs(Number(pos.cost_basis || 0)) / equity : 0;
    let frac = Math.min(NAME_CAP, 0.018 + 1.6 * edge);
    frac = Math.min(frac, (CLUSTER_CAP[cand.cl] || 0.06) - (clusterUsed[cand.cl] || 0) + held);
    frac = Math.min(frac, TOTAL_CAP - totalUsed + held);
    const want = frac - held;
    const main = state.mains[cand.s];
    if (want < 0.008) continue;
    if (main && main.done && now - main.at < 6 * 3600000) continue;
    if (main && !main.done) {
      const { order } = await getOrder(main.id);
      const filled = Number(order && order.filled_qty || 0);
      if (filled >= main.qty * 0.99) {
        main.done = true; main.at = now; save();
        log({ ev: "main_filled", symbol: cand.s, avg: order.avg_fill_price, qty: filled });
        continue;
      }
      if (now - main.at < 12 * 60000) continue;
      await cancelOrder(main.id);
      main.done = true; save();
      if (main.price >= reserve - 0.0005) { log({ ev: "ladder_exhausted", symbol: cand.s }); continue; }
      main.price = Math.min(reserve, Math.round((main.price + 0.004) * 1000) / 1000);
    }
    // Start the ladder just under the probed ask: fills at the ask when the
    // venue matches there, and only walks up to the reservation if it rests.
    const ladderStart = Math.max(0.5, Math.round((Math.min(reserve, probe.ask - 0.004)) * 1000) / 1000);
    const price = main && main.price ? Math.min(reserve, main.price) : ladderStart;
    const notional = Math.min(want * equity, cash * 0.9);
    const qty = Math.floor((notional / price) * 100) / 100;
    if (qty < 5) continue;
    const { order } = await placeOrder({ symbol: cand.s, side: "buy", qty, price, effect: "open" });
    if (order && order.id) {
      state.mains[cand.s] = { id: order.id, price, qty, at: now, done: false };
      save();
      clusterUsed[cand.cl] = (clusterUsed[cand.cl] || 0) + want;
      totalUsed += want;
    }
  }
}

log({ ev: "start", commit8: COMMIT8, candidates: CANDIDATES.length, seq: state.seq });
for (;;) {
  try { await cycle(); } catch (e) { log({ ev: "cycle_error", err: String(e && e.message || e) }); }
  await sleep(Date.now() > DEADLINE ? 3600000 : CYCLE_MS);
}
