import assert from "node:assert/strict";
import { test } from "node:test";
import { BedrockRuntimeClient } from "@aws-sdk/client-bedrock-runtime";
import { ask } from "../lib/agent";

test("an AI response without a cost report does not display unverified figures", async (t) => {
  const settings = {
    BILLING_MODE: "live",
    BEDROCK_GUARDRAIL_ID: "example",
    BEDROCK_GUARDRAIL_VERSION: "1",
  };
  for (const [name, value] of Object.entries(settings)) {
    const previous = process.env[name];
    process.env[name] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }

  const inventedAmount = "Your bill was $999.99.";
  const invoke = t.mock.method(BedrockRuntimeClient.prototype, "send", async () => ({
    stopReason: "end_turn",
    output: { message: { role: "assistant", content: [{ text: inventedAmount }] } },
  }));

  const result = await ask("What did I spend last month?");
  assert.equal(invoke.mock.callCount(), 1);
  assert.equal(result.report, undefined);
  assert.match(result.summary, /couldn’t verify a Cost Explorer result/);
  assert(!result.summary.includes(inventedAmount));
});
