import type { BillingMode, CostMetric } from "./types";

export class MissingGuardrailConfiguration extends Error {}

export function billingMode(): BillingMode {
  return process.env.BILLING_MODE === "live" ? "live" : "fixture";
}

export function costMetric(): CostMetric {
  return process.env.COST_EXPLORER_METRIC === "NetUnblendedCost" ? "NetUnblendedCost" : "UnblendedCost";
}

export function liveConfig() {
  const guardrailIdentifier = process.env.BEDROCK_GUARDRAIL_ID;
  const guardrailVersion = process.env.BEDROCK_GUARDRAIL_VERSION;
  if (!guardrailIdentifier || !guardrailVersion || !/^\d+$/.test(guardrailVersion)) {
    throw new MissingGuardrailConfiguration("A versioned Bedrock Guardrail is required in live mode.");
  }
  return {
    region: process.env.AWS_BEDROCK_REGION || "us-east-2",
    modelId: process.env.BEDROCK_MODEL_ID || "global.amazon.ergo-1.0",
    guardrailIdentifier,
    guardrailVersion,
  };
}
