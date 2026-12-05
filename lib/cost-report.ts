import { CostExplorerClient, GetCostAndUsageCommand, type Expression, type GetCostAndUsageResponse } from "@aws-sdk/client-cost-explorer";
import type { ChargeBasis, CostMetric, CostQuery, CostReport, Month } from "./types";

const client = new CostExplorerClient({ region: "us-east-1", maxAttempts: 1 });
const PAGE_LIMIT = 4;
const ROW_LIMIT = 6;
const TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 48;

const MONTH_NAMES = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];
const monthNumbers = new Map(MONTH_NAMES.flatMap((name, month) =>
  [[name, month], [name.slice(0, 3), month]] as [string, number][],
));
monthNumbers.set("sept", 8);
const namedMonth = new RegExp(
  `\\b(${[...monthNumbers.keys()].join("|")})\\b\\.?(?:\\s*,?\\s+(\\d{4})\\b)?`,
  "gi",
);

function monthRange(year: number, month: number): Month {
  return {
    start: new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10),
    end: new Date(Date.UTC(year, month + 1, 1)).toISOString().slice(0, 10),
  };
}

export function closedMonth(now = new Date()): Month {
  return monthRange(now.getUTCFullYear(), now.getUTCMonth() - 1);
}

export function resolveBillingMonth(question: string, now = new Date(), selected?: Month): { month: Month } | { error: string } {
  const requested: { month: number; year?: number }[] = [];
  for (const match of question.matchAll(namedMonth)) {
    const name = match[1].toLowerCase();
    const month = monthNumbers.get(name);
    if (month === undefined) continue;
    if (name === "may" && !match[2] && !/\b(?:for|in|during|of|last)\s+$/i.test(question.slice(0, match.index))) continue;
    requested.push({ month, year: match[2] ? Number(match[2]) : undefined });
  }

  const periods = [...new Set(requested.map(({ month, year }) =>
    monthRange(year ?? now.getUTCFullYear() - Number(month >= now.getUTCMonth()), month).start,
  ))];
  if (periods.length > 1 || /\b(?:last|past)\s+\d+\s+months\b/i.test(question)) {
    return { error: "Ask about one billing month at a time, such as October 2026." };
  }
  if (/\bthis month\b/i.test(question)) {
    return { error: "Choose a completed billing month. Try last month or name a month such as October 2026." };
  }
  if (requested.length === 0) return { month: /\blast month\b/i.test(question) ? closedMonth(now) : selected ?? closedMonth(now) };

  const start = periods[0];
  const current = monthRange(now.getUTCFullYear(), now.getUTCMonth()).start;
  if (start >= current) {
    return { error: "That billing month has not closed yet. Try last month or an earlier month." };
  }
  return { month: monthRange(Number(start.slice(0, 4)), Number(start.slice(5, 7)) - 1) };
}

export function availableMonths(now = new Date()): Month[] {
  return Array.from({ length: 13 }, (_, index) =>
    monthRange(now.getUTCFullYear(), now.getUTCMonth() - index - 1));
}

export function parseCompletedMonth(value: unknown, now = new Date()): Month | undefined {
  if (typeof value !== "string" || !/^[1-9]\d{3}-(0[1-9]|1[0-2])-01$/.test(value)) return;
  const current = monthRange(now.getUTCFullYear(), now.getUTCMonth()).start;
  if (value >= current) return;
  return monthRange(Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1);
}

export function parseCostQuery(value: unknown): CostQuery | undefined {
  if (typeof value !== "object" || !value || Array.isArray(value)) return;
  const input = value as Record<string, unknown>;
  if (input.group === "service" && Object.keys(input).length === 1) return { group: "service" };
  if (input.group === "usage_type" && Object.keys(input).length === 2
    && typeof input.service === "string" && /^[a-z0-9 .,()&+/'\-]{1,120}$/i.test(input.service.trim())) {
    return { group: "usage_type", service: input.service.trim() };
  }
}

export function costFilter(query: CostQuery, basis: ChargeBasis): Expression | undefined {
  const usage: Expression | undefined = basis === "usage"
    ? { Dimensions: { Key: "RECORD_TYPE", Values: ["Usage"] } } : undefined;
  const service: Expression | undefined = query.group === "usage_type"
    ? { Dimensions: { Key: "SERVICE", Values: [query.service] } } : undefined;
  return usage && service ? { And: [usage, service] } : usage ?? service;
}

export function combineReport(
  pages: GetCostAndUsageResponse[],
  month: Month,
  metric: CostMetric,
  query: CostQuery,
  basis: ChargeBasis = "all",
): CostReport {
  const byLabel = new Map<string, number>();
  const currencies = new Set<string>();
  let estimated = false;

  for (const page of pages) {
    for (const result of page.ResultsByTime ?? []) {
      estimated ||= result.Estimated === true;
      for (const group of result.Groups ?? []) {
        const label = group.Keys?.[0];
        const value = group.Metrics?.[metric];
        if (label === undefined || value?.Amount === undefined) continue;
        const amount = Number(value.Amount);
        if (!Number.isFinite(amount)) throw new Error("The billing API returned an invalid cost.");
        if (value.Unit) currencies.add(value.Unit);
        byLabel.set(label, (byLabel.get(label) ?? 0) + amount);
      }
    }
  }
  if (currencies.size > 1) throw new Error("The billing response contained multiple currencies.");
  const entries = [...byLabel].map(([label, amount]) => ({ label, amount }));
  const rows = entries.filter(({ amount }) => amount > 0).sort((a, b) => b.amount - a.amount).slice(0, ROW_LIMIT);
  const total = entries.reduce((sum, row) => sum + row.amount, 0);
  return { month, metric, basis, currency: [...currencies][0] ?? "USD", query, rows, total, estimated, scope: process.env.COST_EXPLORER_BILLING_VIEW_ARN ? "custom" : "primary" };
}

async function fetchReport(query: CostQuery, month: Month, metric: CostMetric, signal: AbortSignal, basis: ChargeBasis, billingViewArn?: string) {
  const pages: GetCostAndUsageResponse[] = [];
  for (let index = 0; index < PAGE_LIMIT; index++) {
    const page = await client.send(new GetCostAndUsageCommand({
      TimePeriod: { Start: month.start, End: month.end },
      Granularity: "MONTHLY",
      Metrics: [metric],
      GroupBy: [{ Type: "DIMENSION", Key: query.group === "service" ? "SERVICE" : "USAGE_TYPE" }],
      BillingViewArn: billingViewArn,
      Filter: costFilter(query, basis),
      NextPageToken: pages.at(-1)?.NextPageToken,
    }), { abortSignal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]) });
    pages.push(page);
    if (!page.NextPageToken) return { report: combineReport(pages, month, metric, query, basis), requests: pages.length };
  }
  throw new Error("The result exceeded the cost query page limit.");
}

type FetchResult = Awaited<ReturnType<typeof fetchReport>>;
const reports = new Map<string, { until: number; report: CostReport }>();
const inFlight = new Map<string, Promise<FetchResult>>();

export async function getCostReport(query: CostQuery, month: Month, metric: CostMetric, signal: AbortSignal, basis: ChargeBasis = "all") {
  const view = process.env.COST_EXPLORER_BILLING_VIEW_ARN;
  const key = JSON.stringify({ scope: view ?? "primary", month, metric, basis, query });
  const previous = reports.get(key);
  if (previous && previous.until > Date.now()) return { cache: "hit" as const, report: previous.report, requests: 0 };

  const running = inFlight.get(key);
  if (running) return { cache: "shared" as const, report: (await running).report, requests: 0 };

  const task = fetchReport(query, month, metric, signal, basis, view);
  inFlight.set(key, task);
  try {
    const result = await task;
    if (reports.size >= MAX_CACHE_ENTRIES) {
      const first = reports.keys().next().value;
      if (first !== undefined) reports.delete(first);
    }
    reports.set(key, { until: Date.now() + TTL_MS, report: result.report });
    return { cache: "miss" as const, ...result };
  } finally {
    inFlight.delete(key);
  }
}
