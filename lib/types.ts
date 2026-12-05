export type BillingMode = "fixture" | "live";
export type ChargeBasis = "all" | "usage";
export type CostMetric = "UnblendedCost" | "NetUnblendedCost";
export type CostQuery = { group: "service" } | { group: "usage_type"; service: string } | { group: "charge_type" };
export type Month = { start: string; end: string };
export type ReportRequest = { month: string; basis: ChargeBasis; service?: string };
export type CostRow = {
  label: string;
  amount: number;
  /** Usage quantity for usage-type rows, in `unit`. Never summed across different units. */
  quantity?: number;
  unit?: string;
  /** True for the "Other (N …)" row that folds the smallest positive charges together. */
  aggregate?: true;
};
export type CostReport = {
  month: Month;
  metric: CostMetric;
  basis: ChargeBasis;
  currency: string;
  query: CostQuery;
  /** Positive charges, largest first, capped; the remainder is folded into one aggregate row. */
  rows: CostRow[];
  /** Negative lines (credits, refunds). rows + adjustments always add up to total. */
  adjustments: CostRow[];
  total: number;
  estimated: boolean;
  scope: "primary" | "custom" | "sample";
};
export type Answer = {
  summary: string;
  report?: CostReport;
  /** Charge-type breakdown (Usage, Credit, Tax, …) so the report total can be reconciled. */
  breakdown?: CostReport;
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
