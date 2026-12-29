"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const L = require("../ui/ledger.js");

// Synthetic examples only. No dependency on the user's clock or account.
const row = (extra = {}) => ({
  date: "2026-12-23", model: "gpt-6.3-astra", speed: "standard", long: false,
  input: 100000, cached: 25000, output: 5000, write: 2000,
  persistent: 0, calls: 1, approximate: 0, ...extra
});
const report = (rows = [row()]) => ({
  schema: 1, scannedAt: Date.UTC(2026, 11, 25) / 1000, files: 16, errors: 0, rows
});
const all = rows => L.aggregate(rows, L.interval(rows, "all", "2026-12-25"));
function near(actual, expected) {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) < 1e-10,
    "expected " + expected + ", got " + actual);
}

test("cache hits are part of input and cache writes only attract the extra 25%", () => {
  // 75k ordinary + 25k cached + 2k write premium + 5k output.
  near(L.price(row()).usd, .600 + .010 + .004 + .200);
  near(L.price(row({ write: 0 })).usd, .810);
  near(L.price(row({ cached: 100000, write: 0, output: 0 })).usd, .040);
  near(L.price(row({ cached: 0, write: 100000, output: 0 })).usd, 1);
  near(L.price(row({ input: 0, cached: 0, write: 0 })).usd, .200);
});

test("short and long Fast quotes use separate input and output factors", () => {
  const large = { long: true, input: 300000, cached: 100000, output: 20000, write: 40000 };
  near(L.price(row(large)).usd, 3.44 + 1.20);
  for (const [data, base] of [[{}, .814], [large, 4.64]]) {
    const fast = L.price(row({ ...data, speed: "fast" }));
    near(fast.usd, base * 2);
    near(fast.premium, base);
    assert.equal(fast.fallback, false);
  }
  // Several short requests may total more than 272k. Only the scanner
  // knows the individual request size, so respect its explicit flag.
  near(L.price(row({ ...large, long: false, calls: 3 })).usd, 2.52);
});

test("model-specific Fast rates are not a universal multiplier", () => {
  for (const [model, standard, fast] of [
    ["gpt-5.6-sol", .710, 1.056], ["gpt-5.5", .710, 1.775],
    ["gpt-5.4", .355, .710], ["gpt-5-mini", .0405, .0729]
  ]) {
    const data = row({ model, output: 10000, cached: 20000, write: 0 });
    near(L.price(data).usd, standard);
    const q = L.price({ ...data, speed: "fast" });
    near(q.usd, fast);
    near(q.premium, fast - standard);
  }
});

test("missing Fast tiers fall back to standard, including unsupported long Fast", () => {
  const short = row({ model: "gpt-5.3-codex", speed: "fast", output: 10000, cached: 20000, write: 0 });
  const large = row({ model: "gpt-5.4", speed: "fast", long: true, input: 300000,
    cached: 100000, output: 20000, write: 40000 });
  for (const [data, cost] of [[short, .2835], [large, 1.55]]) {
    const q = L.price(data);
    near(q.usd, cost);
    assert.equal(q.premium, 0);
    assert.equal(q.fallback, true);
  }
  assert.equal(all([short, large]).fallback, 430000);
});

test("unknown speed uses base prices but keeps a separate token total", () => {
  const data = all([row({ speed: "unknown" })]);
  near(data.usd, .814);
  assert.equal(data.unknown, 105000);
  assert.equal(data.standard + data.fast + data.premium, 0);
  assert.equal(data.priced, data.tokens);
});

test("unknown prices remain null, unclassified totals are not billed as ordinary input", () => {
  const noRate = row({ model: "gpt-5.3-codex-spark" });
  const totalOnly = row({ model: "unknown", input: 111, cached: 0, write: 0, output: 0, approximate: 111 });
  const unknown = all([noRate, totalOnly]);
  assert.equal(unknown.usd, null);
  assert.equal(unknown.priced, 0);
  assert.equal(unknown.unclassified, 111);
  assert.equal(unknown.plain, 75000);
  assert.equal(unknown.models.every(m => m.usd === null), true);
  const partial = all([noRate, totalOnly, row()]);
  near(partial.usd, .814);
  assert.equal(partial.priced, 105000);
  assert.equal(partial.tokens, 210111);
  assert.equal(partial.models[0].model, "gpt-6.3-astra");
});

test("persistence overlaps speed and approximate counts, never adds a second charge", () => {
  const rows = [row({ speed: "fast", persistent: 105000 }),
    row({ persistent: 45000, approximate: 8000 })];
  const summary = all(rows);
  assert.equal(summary.tokens, 210000);
  assert.equal(summary.calls, 2);
  assert.equal(summary.persistent, 150000);
  assert.equal(summary.approximate, 8000);
  assert.equal(summary.standard + summary.fast + summary.unknown, summary.tokens);
  assert.equal(summary.plain + summary.cached + summary.output, summary.tokens);
  near(summary.usd, .814 + 1.628);
  near(summary.premium, .814);
  near(summary.byDay.get("2026-12-23").usd, summary.usd);
  near(summary.models[0].premium, summary.premium);
});

test("every published model accepts valid aggregate inputs at the import boundary", () => {
  for (const name of L.rates.keys()) {
    const data = row({ model: name });
    const verified = L.importSummary(L.exportSummary(report([data])));
    assert.equal(verified.rows[0].model, name);
    for (const speed of ["standard", "fast", "unknown"]) {
      const quote = L.price({ ...data, speed });
      assert.ok(Number.isFinite(quote.usd) && quote.usd > 0, name);
      assert.ok(quote.premium >= 0 && quote.premium <= quote.usd, name);
      if (speed !== "fast") assert.equal(quote.premium, 0, name);
    }
  }
});

test("date controls use local calendar dates, inclusive endpoints and real leap days", () => {
  assert.equal(L.today(new Date(2024, 1, 29, 0, 3)), "2024-02-29");
  assert.equal(L.today(new Date(2024, 1, 29, 23, 59)), "2024-02-29");
  assert.ok(L.validDay("2024-02-29"));
  for (const bad of ["2023-02-29", "2026-04-31", "2026-13-01", "2026-2-1", "", null])
    assert.equal(L.validDay(bad), false);
  for (const [period, from] of [
    ["1", "2024-03-01"], ["7", "2024-02-24"], ["30", "2024-02-01"],
    ["90", "2023-12-03"], ["month", "2024-03-01"], ["year", "2024-01-01"]
  ]) {
    assert.deepEqual(L.interval([], period, "2024-03-01"), { from, to: "2024-03-01" });
  }
  const rows = ["2024-01-02", "2023-12-31", "2024-01-01"].map(date => row({ date }));
  assert.deepEqual(L.interval(rows, "all", "2026-01-01"), { from: "2023-12-31", to: "2024-01-02" });
  const range = { from: "2023-12-31", to: "2024-01-01" };
  assert.deepEqual(L.interval(rows, "custom", "2026-01-01", range), range);
  const filtered = L.aggregate(rows, range);
  assert.equal(filtered.days, 2);
  assert.equal(filtered.tokens, 210000);
  assert.equal(all([]).usd, null);
});

test("chart keeps empty days distinct from activity with no matching price", () => {
  const rows = [row({ date: "2024-03-09" }), row({ date: "2024-03-11", model: "unknown" })];
  const data = all(rows);
  assert.equal(data.days, 2);
  const points = L.bars(data);
  assert.deepEqual(points.map(p => p.from), ["2024-03-09", "2024-03-10", "2024-03-11"]);
  assert.deepEqual(points.map(p => p.tokens), [105000, 0, 105000]);
  assert.deepEqual(points.map(p => p.priced), [105000, 0, 0]);
  assert.equal(points[1].usd, null);
  assert.equal(points[2].usd, null);
  near(points[0].usd, .814);
});

test("binned charts cover the full date range exactly once, including the short final bin", () => {
  const start = Date.UTC(2024, 0, 1);
  const rows = Array.from({ length: 366 }, (_, i) => row({
    date: new Date(start + i * 86400000).toISOString().slice(0, 10),
    model: i % 4 === 0 ? "unknown" : "gpt-5.4", speed: i % 3 ? "standard" : "fast"
  }));
  const data = all(rows);
  for (const max of [1, 7, 42, 365, 400]) {
    const points = L.bars(data, max);
    assert.ok(points.length <= max);
    assert.equal(points[0].from, "2024-01-01");
    assert.equal(points.at(-1).to, "2024-12-31");
    for (let i = 1; i < points.length; i++)
      assert.equal(Date.parse(points[i].from) - Date.parse(points[i - 1].to), 86400000);
    assert.equal(points.reduce((n, p) => n + p.tokens, 0), data.tokens);
    assert.equal(points.reduce((n, p) => n + p.priced, 0), data.priced);
    near(points.reduce((n, p) => n + (p.usd ?? 0), 0), data.usd);
  }
});

test("export strips metadata and derived prices, import recomputes its own estimate", () => {
  const extras = {
    project: "private-location", user: "private-user", sessionId: "private-id",
    device: "private-host", message: "private-content", title: "<b>private</b>", usd: 900000
  };
  const local = { ...report([row(extras)]), ...extras };
  const text = L.exportSummary(local);
  assert.doesNotMatch(text, /private|900000|sessionId|device|files/);
  const doc = JSON.parse(text);
  assert.deepEqual(Object.keys(doc).sort(), ["errors", "format", "rows", "scannedAt"]);
  assert.equal(doc.format, "quotalens-lite/1");
  assert.deepEqual(doc.rows, [row()]);
  Object.assign(doc.rows[0], extras);
  const remote = L.importSummary(JSON.stringify({ ...doc, ...extras }));
  assert.deepEqual(remote.rows, [row()]);
  assert.equal(remote.files, 0);
  assert.doesNotMatch(JSON.stringify(remote), /private|900000/);
  near(all(remote.rows).usd, .814);
});

test("identical local usage is rejected even after reordering or changing the scan time", () => {
  const local = L.validate(report([row(), row({ speed: "fast" })]));
  const doc = JSON.parse(L.exportSummary(local));
  doc.scannedAt++;
  doc.errors++;
  doc.rows.reverse();
  const text = JSON.stringify(doc);
  assert.ok(L.sameUsage(local, L.importSummary(text)));
  assert.throws(() => L.importSummary(text, local), /^Error: same$/);
  doc.rows[0].input++;
  const other = L.importSummary(JSON.stringify(doc), local);
  assert.equal(L.sameUsage(local, other), false);
  assert.equal(all(local.rows.concat(other.rows)).tokens, 420001);
  assert.equal(all(local.rows).tokens, 210000);
  assert.equal(L.sameUsage(null, other), false);
});

test("summary input rejects unexpected model labels, malformed fields and impossible counts", () => {
  const doc = JSON.parse(L.exportSummary(report()));
  const bad = [
    { model: "<b>private</b>" }, { model: "gpt-5-private" }, { model: "__proto__" },
    { speed: "constructor" }, { speed: ["standard"] }, { date: "2026-02-29" },
    { long: "false" }, { input: -1 }, { output: 1.5 }, { output: "5" },
    { cached: null }, { write: -1 }, { approximate: 105001 }, { persistent: 105001 },
    { cached: 99000 }, { cached: 100001, write: 0 }, { calls: 0 }, { calls: 105001 },
    { long: true, input: 272000 }, { long: true, input: 400000, calls: 2 },
    { input: 0, output: 0, cached: 0, write: 0 }, { input: Number.MAX_SAFE_INTEGER + 1 }
  ];
  for (const change of bad) {
    const text = JSON.stringify({ ...doc, rows: [row(change)] });
    assert.throws(() => L.importSummary(text), /Invalid usage summary/, JSON.stringify(change));
  }
  // A large cumulative delta may represent several requests, so its
  // aggregate input alone is insufficient to infer a long-context charge.
  assert.doesNotThrow(() => L.validate(report([row({ input: 400000, approximate: 405000 })])));
});

test("duplicate groups, totals beyond safe integers, broken documents and unsupported schemas are rejected", () => {
  assert.throws(() => L.validate(report([row(), row()])));
  const huge = row({ input: Number.MAX_SAFE_INTEGER - 5000, long: true });
  assert.throws(() => L.validate(report([huge, row({ speed: "fast" })])));
  const doc = JSON.parse(L.exportSummary(report()));
  for (const change of [{ format: "other/1" }, { scannedAt: 0 }, { errors: -1 },
    { rows: [null] }, { rows: [] }, { rows: {} }, { rows: [row(), row()] }]) {
    assert.throws(() => L.importSummary(JSON.stringify({ ...doc, ...change })));
  }
  assert.throws(() => L.importSummary("{"));
  assert.throws(() => L.importSummary(JSON.stringify(report())));
  assert.throws(() => L.validate({ ...report(), schema: 2 }));
  assert.deepEqual(L.validate(report([])).rows, []);
});
