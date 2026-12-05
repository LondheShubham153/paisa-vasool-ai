import assert from "node:assert/strict";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { execFile as execute } from "node:child_process";
import { promisify } from "node:util";
import { resolve } from "node:path";
import { chromium } from "playwright";

const execFile = promisify(execute);
const target = new URL(process.argv[2] ?? "http://127.0.0.1:3048");
const out = resolve(process.argv[3] ?? "test-results");
const kind = process.argv[4] ?? "fixture";
const prefix = process.env.EVIDENCE_PREFIX ?? kind;
const suggestedQuestion = "Which service cost me the most?";
const question = process.env.PAISA_QUESTION ?? suggestedQuestion;
const direct = kind === "report" || kind === "fixture-report";
const live = kind === "live" || kind === "restored" || kind === "report";
const browser = await chromium.launch({ channel: "chrome", headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1080 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.name));
await mkdir(out, { recursive: true });

async function shot(name, redact = false) {
  const options = { path: resolve(out, `${prefix}-${name}.png`), animations: "disabled" };
  if (redact) {
    options.mask = [page.locator(".amount"), page.locator(".row-amount"), page.locator(".agent-note")];
    options.maskColor = "#4b5947";
  }
  await page.screenshot(options);
}

async function getAnswer(trigger) {
  const response = page.waitForResponse((event) => new URL(event.url()).pathname === "/api/chat", { timeout: 65_000 });
  await trigger();
  const result = await response;
  if (!result.ok()) {
    const error = await result.json().catch(() => ({}));
    throw new Error(`App request failed with HTTP ${result.status()}. ${error.error ?? ""}`);
  }
  const answer = await result.json();
  await page.getByRole("region", { name: "Cost breakdown" }).waitFor();
  return answer;
}

async function runQuestion() {
  return getAnswer(async () => {
    if (question === suggestedQuestion) {
      await page.getByRole("button", { name: question }).click();
    } else {
      await page.getByRole("textbox", { name: "Billing question" }).fill(question);
      await page.getByRole("button", { name: "Ask AI", exact: true }).click();
    }
  });
}

async function compareWithAws(report) {
  const aws = process.env.AWS_CLI_PATH;
  if (!aws) return false;
  const group = report.query.group === "usage_type" ? "USAGE_TYPE" : "SERVICE";
  const dimensions = [];
  if (report.basis === "usage") dimensions.push({ Dimensions: { Key: "RECORD_TYPE", Values: ["Usage"] } });
  if (report.query.group === "usage_type") dimensions.push({ Dimensions: { Key: "SERVICE", Values: [report.query.service] } });
  const filter = dimensions.length
    ? ["--filter", JSON.stringify(dimensions.length === 1 ? dimensions[0] : { And: dimensions })]
    : [];
  const { stdout } = await execFile(aws, [
    "ce", "get-cost-and-usage", "--region", "us-east-1", "--profile", process.env.AWS_PROFILE || "default",
    "--time-period", `Start=${report.month.start},End=${report.month.end}`, "--granularity", "MONTHLY",
    "--metrics", report.metric, "--group-by", `Type=DIMENSION,Key=${group}`, ...filter, "--output", "json", "--no-cli-pager",
  ], { timeout: 30_000 });
  const raw = JSON.parse(stdout);
  const totals = new Map();
  for (const time of raw.ResultsByTime) for (const group of time.Groups) {
    const name = group.Keys[0];
    totals.set(name, (totals.get(name) ?? 0) + Number(group.Metrics[report.metric].Amount));
    assert.equal(group.Metrics[report.metric].Unit, report.currency);
  }
  const ranked = [...totals].filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]);
  for (const [index, [name, amount]] of ranked.slice(0, 2).entries()) {
    const row = report.rows[index];
    assert.equal(row.label, name, `Rank ${index + 1} must match AWS`);
    assert(Math.abs(amount - row.amount) < 0.000001, `Rank ${index + 1} cost must match AWS`);
  }
  return true;
}

try {
  await page.goto(target.toString(), { waitUntil: "domcontentloaded", timeout: 35_000 });
  if (kind === "broken") {
    await page.getByRole("heading", { name: "Cost report unavailable." }).waitFor();
    await shot("broken-preview");
    console.log(JSON.stringify({ expectedBrokenPreview: true, pageErrors }));
  } else {
    let unauthorized;
    if (live) {
      await page.getByRole("heading", { name: "Sign in to see your spend." }).waitFor();
      const blocked = await context.request.post(new URL("/api/chat", target).toString(), { data: { question } });
      unauthorized = blocked.status();
      assert.equal(unauthorized, 401);
      await shot("signed-out");
      await page.getByLabel("Demo passphrase").fill((await readFile(resolve(".secrets/passphrase"), "utf8")).trim());
      await Promise.all([
        page.waitForResponse((response) => new URL(response.url()).pathname === "/api/session" && response.ok()),
        page.getByRole("button", { name: "Sign in", exact: true }).click(),
      ]);
    }
    await page.getByRole("heading", { name: "Personal cloud cost tracker" }).waitFor();
    if (process.env.PAISA_EXPECTED_MONTH) {
      await page.getByLabel("Billing month").selectOption(process.env.PAISA_EXPECTED_MONTH);
    }
    if (process.env.PAISA_EXPECTED_BASIS) {
      await page.getByLabel("Charge view").selectOption(process.env.PAISA_EXPECTED_BASIS);
    }
    const answer = direct
      ? await getAnswer(() => page.getByRole("button", { name: "Show breakdown" }).click())
      : await runQuestion();
    assert.equal(answer.trace.mode, live ? "live" : "fixture");
    if (process.env.PAISA_EXPECTED_MONTH) {
      assert.equal(answer.report.month.start, process.env.PAISA_EXPECTED_MONTH);
    }
    if (process.env.PAISA_EXPECTED_BASIS) {
      assert.equal(answer.report.basis, process.env.PAISA_EXPECTED_BASIS);
    }
    let matchesAws = false;
    let warm;
    let drillDown;
    if (live) {
      assert.equal(answer.trace.modelCalls, direct ? 0 : 2);
      assert(answer.trace.costExplorerRequests >= 1 || answer.trace.cache === "hit");
      if (!direct) assert.equal(answer.trace.guardrail, "active");
      matchesAws = await compareWithAws(answer.report);
      await shot("live-query", true);
      if (!direct && kind !== "restored") {
        await new Promise((done) => setTimeout(done, 10_000));
        const repeat = await runQuestion();
        warm = { cache: repeat.trace.cache, costExplorerRequests: repeat.trace.costExplorerRequests };
        assert.equal(warm.cache, "hit");
        assert.equal(warm.costExplorerRequests, 0);
        await shot("cache-hit", true);
      }
    } else {
      await shot("sample-query");
      await page.setViewportSize({ width: 390, height: 844 });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(200);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      await shot("sample-phone");
    }
    if (direct) {
      const first = page.getByRole("button", { name: /^View usage types for/ }).first();
      if (live) await new Promise((done) => setTimeout(done, 1_650));
      const usage = await getAnswer(() => first.click());
      assert.equal(usage.report.month.start, answer.report.month.start);
      assert.equal(usage.report.query.group, "usage_type");
      assert.equal(usage.report.basis, answer.report.basis);
      assert.equal(usage.report.query.service, answer.report.rows[0].label);
      drillDown = { month: usage.report.month, matchesAws: live && await compareWithAws(usage.report) };
      await shot("usage-types", live);
      if (live) await new Promise((done) => setTimeout(done, 1_650));
      const back = await getAnswer(() => page.getByRole("button", { name: "All services" }).click());
      assert.equal(back.report.query.group, "service");
      assert.equal(back.report.basis, answer.report.basis);
      assert.equal(back.report.month.start, answer.report.month.start);
    }
    assert.equal(pageErrors.length, 0, "Browser should report no unhandled errors");
    const evidence = {
      mode: answer.trace.mode,
      unauthorized,
      month: answer.report.month,
      metric: answer.report.metric,
      basis: answer.report.basis,
      matchesAws,
      liveCall: answer.trace,
      repeat: warm,
      drillDown,
      browserErrors: pageErrors,
    };
    await writeFile(resolve(out, `${prefix}-browser-verification.json`), JSON.stringify(evidence, null, 2) + "\n");
    console.log(JSON.stringify(evidence));
  }
} catch (error) {
  await shot("error", true).catch(() => {});
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await browser.close();
}
