"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { TOP_QUESTION } from "../lib/prompt";
import type { Answer, BillingMode, ChargeBasis, CostReport, CostRow, Month, ReportRequest } from "../lib/types";

const metricLabels = { UnblendedCost: "Unblended cost", NetUnblendedCost: "Net unblended cost" };
const basisLabels = { all: "All charge types", usage: "Usage only" };
const scopeLabels = { primary: "Primary billing view", custom: "Custom billing view", sample: "Sample billing view" };
const monthFormat = new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" });
const dateFormat = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const formatMonth = (start: string) => monthFormat.format(new Date(start));

function displayName(name: string) {
  if (name === "AmazonCloudWatch") return "Amazon CloudWatch";
  if (name === "Amazon Elastic Container Service for Kubernetes") return "Amazon EKS";
  return name;
}

function money(value: number, currency: string) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency, currencyDisplay: "narrowSymbol" }).format(value);
}

function quantity(row: CostRow) {
  if (row.quantity === undefined) return "";
  return `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(row.quantity)} ${row.unit ?? ""}`.trim();
}

type Request = ReportRequest | { question: string; month: string; basis: ChargeBasis };

function Breakdown({ report }: { report: CostReport }) {
  const lines = [...report.rows, ...report.adjustments];
  return (
    <div className="adjustments" aria-label="Charge types">
      <h3>By charge type</h3>
      <ul>
        {lines.map((row) => (
          <li key={row.label}><span>{row.label}</span><span className="row-amount">{money(row.amount, report.currency)}</span></li>
        ))}
        <li className="net"><span>Net total</span><span className="row-amount">{money(report.total, report.currency)}</span></li>
      </ul>
    </div>
  );
}

function Report({
  report, breakdown, onRun, busy,
}: { report: CostReport; breakdown?: CostReport; onRun: (request: ReportRequest) => void; busy: boolean }) {
  const [copied, setCopied] = useState("");
  const top = report.rows[0];
  const max = top?.amount ?? 1;
  const query = report.query;
  const usage = query.group === "usage_type";
  const title = usage ? displayName(query.service) : "Cost by service";
  const end = new Date(Date.parse(report.month.end) - 86_400_000);

  async function copyQuery() {
    const details = [
      formatMonth(report.month.start),
      `${dateFormat.format(new Date(report.month.start))} – ${dateFormat.format(end)} inclusive`,
      scopeLabels[report.scope],
      metricLabels[report.metric],
      report.currency,
      report.basis === "usage" ? "Charge type filter: Usage" : "Charge types: all (including credits and tax)",
      usage ? `Group by Usage type · Service: ${query.service}` : "Group by Service",
    ].join("\n");
    try {
      await navigator.clipboard.writeText(details);
      setCopied("Query details copied.");
    } catch {
      setCopied("Clipboard unavailable. The query details are shown below.");
    }
  }

  return (
    <section className="report" aria-label="Cost breakdown">
      <div className="report-header">
        <div>
          {usage && <button type="button" className="text-button" disabled={busy}
            onClick={() => onRun({ month: report.month.start, basis: report.basis })}>← All services</button>}
          <h2>{title}</h2>
        </div>
        <span className="period-label">{formatMonth(report.month.start)}</span>
      </div>
      <div className="report-stats">
        <div><span>{report.basis === "usage" ? "Usage total" : "Total including credits and tax"}</span><strong className="amount">{money(report.total, report.currency)}</strong></div>
        {top && <div>
          <span>{usage ? "Largest usage type" : report.basis === "usage" ? "Largest usage charge" : "Largest billed item"}</span>
          <strong className="top-name">{displayName(top.label)}</strong>
          <span className="row-amount">{money(top.amount, report.currency)}</span>
        </div>}
      </div>
      {top ? (
        <ol className="ranked">
          {report.rows.map((row) => (
            <li key={row.label}>
              {!usage && !row.aggregate && row.label !== "Tax" ? (
                <button type="button" className="row-button" disabled={busy}
                  aria-label={`View usage types for ${displayName(row.label)}`}
                  onClick={() => onRun({ month: report.month.start, service: row.label, basis: report.basis })}>
                  {displayName(row.label)} <span aria-hidden="true">↗</span>
                </button>
              ) : <span>{displayName(row.label)}</span>}
              <span className="row-amount">{quantity(row) && <>{quantity(row)} · </>}{money(row.amount, report.currency)}</span>
              <div className="bar" aria-hidden="true"><span style={{ width: `${row.amount / max * 100}%` }} /></div>
            </li>
          ))}
        </ol>
      ) : <p className="muted">AWS returned no positive charges for this selection.</p>}
      {report.adjustments.length > 0 && (
        <div className="adjustments">
          <h3>Credits and adjustments</h3>
          <ul>
            {report.adjustments.map((row) => (
              <li key={row.label}><span>{displayName(row.label)}</span><span className="row-amount">{money(row.amount, report.currency)}</span></li>
            ))}
          </ul>
          <p className="muted small">Charges above plus these adjustments add up to the {money(report.total, report.currency)} total.</p>
        </div>
      )}
      {breakdown && <Breakdown report={breakdown} />}
      <div className="report-meta">
        <p>{scopeLabels[report.scope]} · {metricLabels[report.metric]} · {report.currency}
          {report.estimated ? " · Estimated by AWS" : ""} · {basisLabels[report.basis]}</p>
        <p>{dateFormat.format(new Date(report.month.start))} – {dateFormat.format(end)}</p>
      </div>
      <div className="report-actions">
        <button className="text-button" type="button" onClick={() => void copyQuery()}>Copy query details</button>
        {report.scope !== "sample" && <a className="text-button" href="https://console.aws.amazon.com/costmanagement/home#/cost-explorer" target="_blank" rel="noreferrer">Open Cost Explorer ↗</a>}
      </div>
      {copied && <p className="muted small" role="status">{copied}</p>}
    </section>
  );
}

function Trace({ trace }: { trace: Answer["trace"] }) {
  const assistant = trace.source === "assistant";
  const cache = { hit: "Hit", miss: "Miss", shared: "Shared request", unused: "—" };
  const provider = trace.mode === "fixture" ? "Sample data" : assistant
    ? /^(?:global|us)\.amazon\.ergo-1\.0$/.test(trace.model) ? "Amazon Ergo" : trace.model || "Sample data"
    : "Cost Explorer report";
  return (
    <details className="trace" open>
      <summary>Request details</summary>
      <dl>
        <div><dt>Source</dt><dd>{provider}</dd></div>
        <div><dt>Cost Explorer requests</dt><dd>{trace.costExplorerRequests}</dd></div>
        <div><dt>Query cache</dt><dd className={trace.cache === "hit" ? "accent" : ""}>{cache[trace.cache]}</dd></div>
        {assistant && <div><dt>Completed model calls</dt><dd>{trace.modelCalls}</dd></div>}
        {assistant && <div><dt>Input / output tokens</dt><dd>{trace.inputTokens.toLocaleString()} / {trace.outputTokens.toLocaleString()}</dd></div>}
        {trace.guardrail && <div><dt>Bedrock Guardrail</dt><dd>{trace.guardrail === "active" ? "Active" : "Intervened"}</dd></div>}
      </dl>
      {trace.estimatedCostUsd !== undefined && <div className="trace-cost">
        <span>Estimated request cost</span>
        <strong>${trace.estimatedCostUsd.toFixed(4)}</strong>
        <small>{assistant ? "Model and primary-view API requests. Guardrails and logs are billed separately." : "Primary-view Cost Explorer API requests."}</small>
      </div>}
    </details>
  );
}

export function Workspace({
  mode, initiallySignedIn, rehearsalError, months,
}: { mode: BillingMode; initiallySignedIn: boolean; rehearsalError: boolean; months: Month[] }) {
  const [signedIn, setSignedIn] = useState(initiallySignedIn);
  const [signInReady, setSignInReady] = useState(initiallySignedIn);
  const [passphrase, setPassphrase] = useState("");
  const [showPassphrase, setShowPassphrase] = useState(false);
  const [selectedMonth, setSelectedMonth] = useState(months[0].start);
  const [basis, setBasis] = useState<ChargeBasis>("all");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<Answer>();
  const [report, setReport] = useState<CostReport>();
  const [breakdown, setBreakdown] = useState<CostReport>();
  const [answerQuestion, setAnswerQuestion] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState("");
  const [lastRequest, setLastRequest] = useState<Request>();
  const running = useRef(false);
  const live = mode === "live";
  const options = months.some((m) => m.start === selectedMonth)
    ? months.map((m) => m.start) : [selectedMonth, ...months.map((m) => m.start)];

  useEffect(() => setSignInReady(true), []);

  async function session(action: "signin" | "signout") {
    if (running.current) return;
    running.current = true;
    setError("");
    setPending(action === "signin" ? "Signing in…" : "Signing out…");
    try {
      const response = await fetch("/api/session", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "signin" ? { action, passphrase } : { action }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setSignedIn(action === "signin");
      setPassphrase("");
      setShowPassphrase(false);
      setAnswer(undefined);
      setReport(undefined);
      setBreakdown(undefined);
      setAnswerQuestion("");
      setQuestion("");
      setLastRequest(undefined);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "Sign-in could not complete.");
    } finally {
      running.current = false;
      setPending("");
    }
  }

  async function submit(request: Request) {
    if (running.current) return;
    const ai = "question" in request;
    running.current = true;
    setError("");
    setLastRequest(request);
    setPending(ai ? "AI is checking Cost Explorer…" : `Loading the ${formatMonth(request.month)} report…`);
    try {
      const response = await fetch("/api/chat", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request),
      });
      const data = await response.json();
      if (response.status === 401) {
        setSignedIn(false);
        setAnswer(undefined);
        setReport(undefined);
        setBreakdown(undefined);
        setAnswerQuestion("");
      }
      if (!response.ok) throw new Error(data.error);
      const next = data as Answer;
      setAnswer(next);
      setAnswerQuestion(ai ? request.question : "");
      if (next.report) {
        setReport(next.report);
        setBreakdown(next.breakdown);
        setSelectedMonth(next.report.month.start);
        setBasis(next.report.basis);
      }
      if (ai) setQuestion("");
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "The request could not complete.");
    } finally {
      running.current = false;
      setPending("");
    }
  }

  function onAsk(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (question.trim()) void submit({ month: selectedMonth, basis, question: question.trim() });
  }

  return (
    <div className="shell">
      <header className="masthead">
        <div className="wordmark"><span className="mark" aria-hidden="true"><i /><i /><i /></span>Paisa Vasool <b>AI</b></div>
        <div className="header-actions">
          <span className="mode"><i aria-hidden="true" />{live ? "Live AWS" : "Sample data"}</span>
          {live && signedIn && <button className="text-button" onClick={() => void session("signout")} disabled={Boolean(pending)}>Sign out</button>}
        </div>
      </header>
      <main>
        {rehearsalError ? (
          <section className="signin"><h1>Cost report unavailable.</h1><p>The preview UI cannot display the report.</p></section>
        ) : !signedIn ? (
          <section className="signin">
            <h1>Sign in to see your spend.</h1>
            <p>Enter the demo passphrase to open your private AWS billing workspace.</p>
            <form method="post" onSubmit={(e) => { e.preventDefault(); void session("signin"); }}>
              <label htmlFor="passphrase">Demo passphrase</label>
              <div className="composer">
                <input id="passphrase" type={showPassphrase ? "text" : "password"} autoComplete="current-password"
                  maxLength={160} value={passphrase} onChange={(e) => setPassphrase(e.target.value)} disabled={!signInReady} required />
                <button className="subtle-button" type="button" aria-label={showPassphrase ? "Hide passphrase" : "Show passphrase"}
                  disabled={!signInReady} onClick={() => setShowPassphrase(!showPassphrase)}>{showPassphrase ? "Hide" : "Show"}</button>
                <button className="primary" disabled={!signInReady || Boolean(pending)}>{pending || "Sign in"}</button>
              </div>
            </form>
            {error && <p className="error" role="alert">{error}</p>}
          </section>
        ) : (
          <>
            <div className="intro"><h1>Personal cloud cost tracker</h1><p>Explore your AWS costs by month and see which services drove the bill.</p><a className="text-button jump-ai" href="#ask-ai">Jump to Ask AI ↓</a></div>
            <div className="workspace">
              <div className="main-column">
                <form className="report-controls" onSubmit={(e) => { e.preventDefault(); void submit({ month: selectedMonth, basis }); }}>
                  <div>
                    <label htmlFor="billing-month">Billing month</label>
                    <select id="billing-month" value={selectedMonth} onChange={(e) => setSelectedMonth(e.target.value)} disabled={Boolean(pending)}>
                      {options.map((start) => <option key={start} value={start}>{formatMonth(start)}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="charge-basis">Charge view</label>
                    <select id="charge-basis" value={basis} onChange={(e) => setBasis(e.target.value === "usage" ? "usage" : "all")} disabled={Boolean(pending)}>
                      <option value="all">All charge types</option>
                      <option value="usage">Usage only</option>
                    </select>
                  </div>
                  <button className="primary" disabled={Boolean(pending)}>Show breakdown</button>
                  <p className="basis-help">{basis === "usage" ? "Includes AWS Usage lines before credits. Excludes other charge types." : "Includes credits, tax, and other billing adjustments."}</p>
                </form>
                <div className="feedback" aria-live="polite">
                  {pending && <p className="status"><span className="spinner" aria-hidden="true" />{pending}</p>}
                </div>
                {error && <div className="error" role="alert">{error}
                  {lastRequest && <button type="button" className="text-button" disabled={Boolean(pending)} onClick={() => void submit(lastRequest)}>Try again</button>}
                </div>}
                {report
                  ? <>
                      {answer && !answer.report && <p className="muted small">Showing the previous report.</p>}
                      <Report key={`${report.month.start}/${JSON.stringify(report.query)}/${report.basis}`} report={report} breakdown={breakdown}
                        onRun={(req) => void submit(req)} busy={Boolean(pending)} />
                    </>
                  : <div className="empty">
                      <div className="empty-chart" aria-hidden="true"><i /><i /><i /></div>
                      <h2>Your monthly report will appear here</h2>
                      <p>Select a service in the report to see the usage behind its charge.</p>
                    </div>}
              </div>
              <aside className="side-column" aria-label="Ask AI and request details">
                <section className="assistant" id="ask-ai">
                  <h2>Ask AI</h2>
                  <p className="muted">Ask about {formatMonth(selectedMonth)} · {basisLabels[basis]}. You can name another month or say “before credits.”</p>
                  <form onSubmit={onAsk}>
                    <label htmlFor="question">Billing question</label>
                    <textarea id="question" rows={3} placeholder="Which service cost the most in October?"
                      value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={500} required />
                    <button className="secondary" disabled={Boolean(pending) || !question.trim()}>Ask AI</button>
                  </form>
                  <button type="button" className="suggestion" disabled={Boolean(pending)}
                    onClick={() => void submit({ month: selectedMonth, basis, question: TOP_QUESTION })}>
                    {TOP_QUESTION}
                  </button>
                  {answer?.trace.source === "assistant" && answer.summary && <div className="agent-note" role="status">
                    <strong>{answerQuestion}</strong><p>{answer.summary}</p>
                  </div>}
                </section>
                {answer && <Trace trace={answer.trace} />}
              </aside>
            </div>
          </>
        )}
      </main>
      <footer><span>TrainWithShubham</span><span>Read-only billing access</span></footer>
    </div>
  );
}
