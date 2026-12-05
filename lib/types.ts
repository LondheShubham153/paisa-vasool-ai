export type BillingMode = "fixture" | "live";
export type ChargeBasis = "all" | "usage";
export type CostMetric = "UnblendedCost" | "NetUnblendedCost";
export type CostQuery = { group: "service" } | { group: "usage_type"; service: string };
export type Month = { start: string; end: string };
export type ReportRequest = { month: string; basis: ChargeBasis; service?: string };
export type CostRow = { label: string; amount: number };
export type CostReport = {
  month: Month;
  metric: CostMetric;
  basis: ChargeBasis;
  currency: string;
  query: CostQuery;
  rows: CostRow[];
  total: number;
  estimated: boolean;
  scope: "primary" | "custom" | "sample";
};
export type Answer = {
  summary: string;
  report?: CostReport;
  trace: {
    mode: BillingMode;
    source: "report" | "assistant";
    model: string;
    modelCalls: number;
    inputTokens: number;
    outputTokens: number;
    cache: "hit" | "miss" | "shared" | "unused";
    costExplorerRequests: number;
    estimatedCostUsd?: number;
    guardrail?: "active" | "intervened";
  };
};
