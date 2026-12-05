import assert from "node:assert/strict";
import { test } from "node:test";
import { CostExplorerClient, type GetCostAndUsageResponse } from "@aws-sdk/client-cost-explorer";
import { directReport } from "../lib/agent";
import { checkPassphrase, isAuthorized, signSession } from "../lib/auth";
import { availableMonths, closedMonth, combineReport, costFilter, parseCompletedMonth, parseCostQuery, resolveBillingMonth } from "../lib/cost-report";

test("last closed month uses UTC and rolls back across new year", () => {
  assert.deepEqual(closedMonth(new Date("2027-01-01T00:01:00Z")), { start: "2026-12-01", end: "2027-01-01" });
  assert.deepEqual(closedMonth(new Date("2026-12-31T23:59:00Z")), { start: "2026-11-01", end: "2026-12-01" });
});

test("named months resolve to an exact completed UTC billing period", () => {
  const now = new Date("2026-12-04T12:00:00Z");
  const october = { month: { start: "2026-10-01", end: "2026-11-01" } };
  assert.deepEqual(resolveBillingMonth("which service costed me the most in october", now), october);
  assert.deepEqual(resolveBillingMonth("What did I spend in Oct. 2026?", now), october);
  assert.deepEqual(resolveBillingMonth("Which service cost the most last month?", now), {
    month: { start: "2026-11-01", end: "2026-12-01" },
  });
  assert.deepEqual(resolveBillingMonth("December spending", now), {
    month: { start: "2025-12-01", end: "2026-01-01" },
  });
  assert.deepEqual(resolveBillingMonth("May I see last month’s spend?", now), {
    month: { start: "2026-11-01", end: "2026-12-01" },
  });
  assert("error" in resolveBillingMonth("December 2026 spend so far", now));
  assert("error" in resolveBillingMonth("Compare October and November", now));
});

test("the report picker accepts completed months and sets the fallback for AI questions", () => {
  const now = new Date("2026-12-04T12:00:00Z");
  const october = parseCompletedMonth("2026-10-01", now);
  assert.deepEqual(october, { start: "2026-10-01", end: "2026-11-01" });
  assert.equal(parseCompletedMonth("2026-12-01", now), undefined);
  assert.equal(parseCompletedMonth("2026-10-31", now), undefined);
  assert.equal(parseCompletedMonth("2026-00-01", now), undefined);
  assert.equal(availableMonths(now).length, 13);
  assert.deepEqual(resolveBillingMonth("Which service cost me the most?", now, october), { month: october });
  assert.deepEqual(resolveBillingMonth("Which service cost me the most last month?", now, october), { month: closedMonth(now) });
});

test("tool schema fixes billing scope and allows one supported service filter", () => {
  assert.deepEqual(parseCostQuery({ group: "service" }), { group: "service" });
  assert.deepEqual(parseCostQuery({ group: "usage_type", service: " Amazon EC2 " }), { group: "usage_type", service: "Amazon EC2" });
  assert.equal(parseCostQuery({ group: "service", account: "another" }), undefined);
  assert.equal(parseCostQuery({ group: "usage_type", service: "" }), undefined);
  assert.equal(parseCostQuery({ group: "region" }), undefined);
});

test("usage-only reports exclude credit and tax lines, including in the service drill-down", () => {
  const service = { group: "usage_type" as const, service: "Amazon Elastic Compute Cloud - Compute" };
  const usage = { Dimensions: { Key: "RECORD_TYPE", Values: ["Usage"] } };
  const serviceFilter = { Dimensions: { Key: "SERVICE", Values: [service.service] } };
  assert.equal(costFilter({ group: "service" }, "all"), undefined);
  assert.deepEqual(costFilter({ group: "service" }, "usage"), usage);
  assert.deepEqual(costFilter(service, "all"), serviceFilter);
  assert.deepEqual(costFilter(service, "usage"), { And: [usage, serviceFilter] });
});

test("report merges pages and ranks only positive charge rows", () => {
  const row = (label: string, amount: string) => ({
    Keys: [label], Metrics: { UnblendedCost: { Amount: amount, Unit: "USD" } },
  });
  const result = combineReport([
    { ResultsByTime: [{ Groups: [row("EC2", "22.25"), row("Credits", "-3.00")] }] },
    { ResultsByTime: [{ Estimated: true, Groups: [row("S3", "2.30"), row("EC2", "5.75")] }] },
  ], { start: "2026-11-01", end: "2026-12-01" }, "UnblendedCost", { group: "service" });
  assert.deepEqual(result.rows, [{ label: "EC2", amount: 28 }, { label: "S3", amount: 2.3 }]);
  assert.equal(result.total, 27.3);
  assert.equal(result.currency, "USD");
  assert.equal(result.estimated, true);
});

test("demo sign-in and signed session are closed on bad credentials or expiry", () => {
  const secret = "a".repeat(48);
  const token = signSession(secret, 1500);
  assert(isAuthorized(token, secret, 1499));
  assert(!isAuthorized(token, secret, 1500));
  assert(!isAuthorized(token.replace("1500", "9999"), secret, 1499));
  assert(!isAuthorized(token, undefined, 1499));
  assert(!checkPassphrase("short", "short"));
  assert(checkPassphrase(secret, secret));
  assert(!checkPassphrase("b".repeat(48), secret));
});

const OCT = { start: "2026-10-01", end: "2026-11-01" };
const sum = (rows: { amount: number }[]) => rows.reduce((total, row) => total + row.amount, 0);
const line = (label: string, amount: number, quantity?: { amount: number; unit: string }) => ({
  Keys: [label],
  Metrics: {
    UnblendedCost: { Amount: String(amount), Unit: "USD" },
    ...(quantity ? { UsageQuantity: { Amount: String(quantity.amount), Unit: quantity.unit } } : {}),
  },
});

test("more than the row limit folds the smallest charges into one Other row and still reconciles", () => {
  // Eleven services with positive usage charges (fictional amounts).
  const services = [88.4, 61.25, 19.8, 14.1, 9.95, 7.6, 5.35, 0.55, 0.3, 0.2, 0.05];
  const report = combineReport([{ ResultsByTime: [{ Groups: services.map((amount, i) => line(`Service ${i}`, amount)) }] }],
    OCT, "UnblendedCost", { group: "service" }, "usage");
  assert.equal(report.rows.length, 8);
  const other = report.rows.at(-1)!;
  assert.equal(other.aggregate, true);
  assert.equal(other.label, "Other (4 services)");
  assert(Math.abs(other.amount - (0.55 + 0.3 + 0.2 + 0.05)) < 1e-9);
  assert(report.rows.slice(0, -1).every((row) => !row.aggregate));
  assert(Math.abs(report.total - 207.55) < 1e-9);
  assert(Math.abs(sum(report.rows) + sum(report.adjustments) - report.total) < 1e-9);
});

test("credits and other negative lines go to adjustments so rows plus adjustments equal the total", () => {
  const report = combineReport([{ ResultsByTime: [{ Groups: [
    line("EC2", 100), line("Tax", 4.18), line("Credit", -170), line("Refund", -1.5), line("Free", 0),
  ] }] }], OCT, "UnblendedCost", { group: "charge_type" });
  assert.deepEqual(report.rows.map((row) => row.label), ["EC2", "Tax"]);
  assert.deepEqual(report.adjustments, [{ label: "Credit", amount: -170 }, { label: "Refund", amount: -1.5 }]);
  assert(Math.abs(report.total - (100 + 4.18 - 170 - 1.5)) < 1e-9);
  assert(Math.abs(sum(report.rows) + sum(report.adjustments) - report.total) < 1e-9);
});

test("usage quantities are summed per usage type within one unit and dropped when units differ", () => {
  const report = combineReport([
    { ResultsByTime: [{ Groups: [line("BoxUsage", 10, { amount: 100, unit: "Hrs" }), line("Mixed", 5, { amount: 1, unit: "GB" })] }] },
    { ResultsByTime: [{ Groups: [line("BoxUsage", 5, { amount: 50.5, unit: "Hrs" }), line("Mixed", 5, { amount: 2, unit: "Hrs" })] }] },
  ], OCT, "UnblendedCost", { group: "usage_type", service: "Amazon EC2" });
  const box = report.rows.find((row) => row.label === "BoxUsage")!;
  assert.deepEqual([box.quantity, box.unit, box.amount], [150.5, "Hrs", 15]);
  const mixed = report.rows.find((row) => row.label === "Mixed")!;
  assert.equal(mixed.quantity, undefined);
  // Quantities are only read for usage-type reports.
  const service = combineReport([{ ResultsByTime: [{ Groups: [line("EC2", 1, { amount: 9, unit: "Hrs" })] }] }],
    OCT, "UnblendedCost", { group: "service" });
  assert.equal(service.rows[0].quantity, undefined);
});

test("charge-type reports apply only the charge filter the caller asked for", () => {
  assert.equal(costFilter({ group: "charge_type" }, "all"), undefined);
});

test("sample mode keeps the documented totals and reconciles through the live report code", async () => {
  const usage = await directReport(OCT, { group: "service" }, "usage");
  const all = await directReport(OCT, { group: "service" }, "all");
  assert.equal(usage.report!.scope, "sample");
  assert(Math.abs(usage.report!.total - 737.11) < 1e-9);
  assert(Math.abs(all.report!.total - 455.04) < 1e-9);
  for (const answer of [usage, all]) {
    const { report, breakdown } = answer;
    assert(Math.abs(sum(report!.rows) + sum(report!.adjustments) - report!.total) < 1e-9);
    // The charge-type view explains the gap: Usage less Credit equals the all-charges total.
    assert(Math.abs(breakdown!.total - 455.04) < 1e-9);
    assert.deepEqual(breakdown!.rows.map((row) => row.label), ["Usage"]);
    assert.deepEqual(breakdown!.adjustments.map((row) => row.label), ["Credit"]);
  }
  const drill = await directReport(OCT, { group: "usage_type", service: "AmazonCloudWatch" }, "all");
  assert.equal(drill.breakdown, undefined);
  assert.deepEqual(drill.report!.rows.map((row) => [row.label, row.quantity, row.unit]),
    [["DataProcessing-Bytes", 204.6, "GB"], ["TimedStorage-ByteHrs", 131, "GB-Mo"]]);
});

test("live report fetches the service view and the charge-type view and counts both requests", async (t) => {
  const previous = process.env.BILLING_MODE;
  process.env.BILLING_MODE = "live";
  t.after(() => { if (previous === undefined) delete process.env.BILLING_MODE; else process.env.BILLING_MODE = previous; });
  const month = { start: "2026-09-01", end: "2026-10-01" };
  const groupKeys: string[] = [];
  t.mock.method(CostExplorerClient.prototype, "send", async (command: { input: { GroupBy: { Key: string }[] } }) => {
    const key = command.input.GroupBy[0].Key;
    groupKeys.push(key);
    const response: GetCostAndUsageResponse = { ResultsByTime: [{ Groups: key === "RECORD_TYPE"
      ? [line("Usage", 200), line("Credit", -150), line("Tax", 5)]
      : [line("EC2", 120), line("EKS", 80)] }] };
    return response;
  });
  const answer = await directReport(month, { group: "service" }, "usage");
  assert.deepEqual(groupKeys, ["SERVICE", "RECORD_TYPE"]);
  assert.equal(answer.trace.costExplorerRequests, 2);
  assert.equal(answer.trace.estimatedCostUsd, 0.02);
  assert(Math.abs(answer.breakdown!.total - 55) < 1e-9);
});

test("a failed charge-type query does not hide the verified service report", async (t) => {
  const previous = process.env.BILLING_MODE;
  process.env.BILLING_MODE = "live";
  t.after(() => { if (previous === undefined) delete process.env.BILLING_MODE; else process.env.BILLING_MODE = previous; });
  t.mock.method(console, "error", () => {});
  t.mock.method(CostExplorerClient.prototype, "send", async (command: { input: { GroupBy: { Key: string }[] } }) => {
    if (command.input.GroupBy[0].Key === "RECORD_TYPE") throw new Error("boom");
    return { ResultsByTime: [{ Groups: [line("EC2", 10)] }] } satisfies GetCostAndUsageResponse;
  });
  const answer = await directReport({ start: "2026-08-01", end: "2026-09-01" }, { group: "service" }, "all");
  assert.equal(answer.report!.total, 10);
  assert.equal(answer.breakdown, undefined);
  assert.equal(answer.trace.costExplorerRequests, 1);
});

test("a result larger than the page limit is an error, not a silently partial total", async (t) => {
  const previous = process.env.BILLING_MODE;
  process.env.BILLING_MODE = "live";
  t.after(() => { if (previous === undefined) delete process.env.BILLING_MODE; else process.env.BILLING_MODE = previous; });
  const calls = t.mock.method(CostExplorerClient.prototype, "send", async () =>
    ({ ResultsByTime: [{ Groups: [line("EC2", 1)] }], NextPageToken: "more" }) satisfies GetCostAndUsageResponse);
  await assert.rejects(directReport({ start: "2026-07-01", end: "2026-08-01" }, { group: "service" }, "all"), /page limit/);
  assert.equal(calls.mock.callCount(), 4);
});
