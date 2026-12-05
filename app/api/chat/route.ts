import { NextRequest, NextResponse } from "next/server";
import { ask, directReport } from "../../../lib/agent";
import { isAuthorized, jsonFromSameSite, SESSION_COOKIE } from "../../../lib/auth";
import { billingMode, MissingGuardrailConfiguration } from "../../../lib/config";
import { parseCompletedMonth, parseCostQuery } from "../../../lib/cost-report";

export const runtime = "nodejs";
export const maxDuration = 60;

let active = 0;
let nextLiveRequestAt = 0;

function json(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: NextRequest) {
  const live = billingMode() === "live";
  if (live && !isAuthorized(request.cookies.get(SESSION_COOKIE)?.value, process.env.DEMO_SESSION_SECRET)) {
    return json({ error: "Sign in to view live billing data." }, 401);
  }
  if (!jsonFromSameSite(request)) return json({ error: "Unsupported request." }, 415);
  const raw = await request.text();
  if (raw.length > 4096) return json({ error: "Request too large." }, 413);
  let input: { question?: unknown; month?: unknown; basis?: unknown; service?: unknown } | null;
  try {
    input = JSON.parse(raw);
  } catch {
    return json({ error: "Invalid request." }, 400);
  }
  if (input?.basis !== undefined && input.basis !== "all" && input.basis !== "usage") {
    return json({ error: "Choose All charge types or Usage only." }, 400);
  }
  const basis = input?.basis === "usage" ? "usage" : "all";
  const isReport = input?.question === undefined;
  const month = parseCompletedMonth(input?.month);
  const query = parseCostQuery(input?.service === undefined
    ? { group: "service" }
    : { group: "usage_type", service: input.service });
  const question = typeof input?.question === "string" ? input.question.trim() : "";
  if (isReport && (!month || !query)) return json({ error: "Choose a completed billing month from the list." }, 400);
  if (!isReport && (!question || question.length > 500 || (input?.month !== undefined && !month))) {
    return json({ error: "Choose a billing month and enter a question of up to 500 characters." }, 400);
  }
  if (live && (active > 0 || (!isReport && Date.now() < nextLiveRequestAt))) {
    return json({ error: "A live query just ran. Wait a moment and try again." }, 429);
  }

  if (live) {
    active++;
    if (!isReport) nextLiveRequestAt = Date.now() + 1_500;
  }
  try {
    return json(isReport && month && query ? await directReport(month, query, basis) : await ask(question, month, basis));
  } catch (error) {
    if (error instanceof MissingGuardrailConfiguration) {
      return json({ error: "Ask AI needs a published Bedrock Guardrail. Set its ID and version, or use Show breakdown." }, 503);
    }
    console.error(JSON.stringify({
      event: "paisa_query_failed", errorType: error instanceof Error ? error.name : "UnknownError",
    }));
    if (error instanceof Error && error.name === "ThrottlingException") {
      return json({ error: "Bedrock is limiting requests. Wait a moment and try again." }, 429);
    }
    if (error instanceof Error && error.name === "DataUnavailableException") {
      return json({ error: "AWS has no billing data for that month. Choose another month and try again." }, 422);
    }
    return json({
      error: isReport ? "Cost Explorer could not load the report. Try again."
        : "The AI request could not finish. Try again or use Show breakdown for the billing data.",
    }, 503);
  } finally {
    if (live) active--;
  }
}
