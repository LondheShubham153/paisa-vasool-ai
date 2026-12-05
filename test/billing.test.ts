import assert from "node:assert/strict";
import { test } from "node:test";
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
