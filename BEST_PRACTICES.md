# FinOps best practices for AWS cost apps

Use this guide when building from Paisa Vasool AI or extending its billing reports, AI assistant, or Amplify deployment. Start with the smallest change that lets a user see a cost, explain it, or decide who should act. The [README](README.md) covers running the current app. The guide also describes practices to apply when adding capabilities such as tag-based reports or multi-user access.

## Run a weekly FinOps review

| Phase | What to do | Evidence to keep |
| --- | --- | --- |
| Inform | Open the saved report for a consistent billing scope. Find the service and usage type driving spend. Identify the owner. | Month or date range, billing view, metric, charge type, and cost driver. |
| Optimize | Investigate a sizing, cleanup, or pricing change. Compare its cost with the workload’s performance and reliability needs. | Baseline, proposal, expected impact, and dependencies. |
| Operate | Assign an owner and a review date. Check alerts. Compare cost and performance after the change. | Decision, follow-up, and measured result. |

For a 10-minute weekly check, spend three minutes on the report, two on alerts, three inspecting one driver, and two recording the action, owner, and review date. Compare like-for-like usage periods. When demand changes, use a suitable unit cost, such as cost per request, alongside the total. Label projected savings as estimates and measure realized savings after the change. [FinOps Foundation phases](https://framework.finops.org/framework/phases/) · [AWS Well-Architected Cost Optimization](https://docs.aws.amazon.com/wellarchitected/latest/cost-optimization-pillar/)

## Make cost reports reproducible

- Make the report's billing scope, date range, granularity, currency, metric, and charge filter visible. Resolve the authorized billing view server-side. For a completed October report, use October 1 through November 1 exclusive in the API and label the dates October 1–31 in the UI.
- Use a consistent metric when comparing reports. Label `UnblendedCost`, `NetUnblendedCost`, or an amortized metric precisely. Keep estimated or current-month data labeled. Distinguish delayed data, an empty query result, and an API error.
- **Usage only** in this app means `RECORD_TYPE=Usage`. **All charge types** uses the same billing scope and time range without that filter. Credits, fees, tax, and the effect of commitments can change both the total and service ranking.
- Explain a bill with the full set of returned charge lines. Include negative adjustments in totals. Label a chart that only lists leading positive charges and show a charge-type breakdown when users need to reconcile the total. When reconciling with an invoice, account for differences in tax, rounding, and service grouping.
- Start with **service → usage type → next action**. Keep EC2 compute and EC2 - Other distinct. EKS cluster hours alone cannot attribute all EC2 costs to a cluster. Display usage quantities with their units and avoid aggregating hours, bytes, and GB-months into one number.
- Read all pages up to an explicit limit. If a query exceeds that limit, return an actionable error. Aggregate the full scope before rounding for display. Verify dollar figures and rankings against a separate Cost Explorer query using matching parameters.

[How Bills and Cost Explorer differ](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/differences-billing-data-cost-explorer-data.html) · [Cost Explorer filters](https://docs.aws.amazon.com/cost-management/latest/userguide/ce-filtering.html)

## Attribute spend and monitor it

- Use a consistent tag convention, such as `Project`, `Owner`, and `Env`. Pick values that route a charge to the team responsible for it. Tag distinct billable resources where supported, including an EC2 instance and its EBS volumes. Make unallocated spend visible when building a tag report.
- Activate the relevant keys in **Billing → Cost allocation tags**. Resource tags, active billing tag keys, and published tagged usage are three different states. A new key can take up to 24 hours to appear for activation, then up to another 24 hours to activate. Cost Explorer publishes updated data on its own schedule and some source data can arrive later. Show pending attribution as pending. [Activate user-defined tags](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/activating-tags.html) · [Cost Explorer refresh cadence](https://docs.aws.amazon.com/cost-management/latest/userguide/ce-what-is.html)
- Verify a tagging change with **Cost Explorer → date range → Region → Group by Tag → Project**. Filter to the project and switch to **Usage type** to inspect compute and storage. For historical gaps, consider backfill only when the resource had the tag at the time and the account owner intends to update historical reports. [AWS tag backfill](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/cost-allocation-backfill.html)
- Use **AWS Budgets** for actual and forecast thresholds against a planned limit. Use **Cost Anomaly Detection** to investigate spend that differs from its expected pattern. Route both to an owner who can act. A budget notification alone does not stop resources. Check current Free Tier eligibility, expiry, and usage limits before relying on any free allowance. [AWS Budgets](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html) · [Cost Anomaly Detection](https://docs.aws.amazon.com/cost-management/latest/userguide/manage-ad.html)

## Review optimization options in order

| Opportunity | What to check before acting |
| --- | --- |
| Idle resources | Review unattached EBS volumes, idle load balancers, and stopped EC2 instances. Confirm their owners, traffic or usage history, dependencies, and recovery needs. EBS storage can still cost money while an instance is stopped. |
| Rightsizing | Check utilization over a representative period, including peaks and memory data where available. Compare with the workload’s requirements, then recheck performance after a change. Compute Optimizer can surface candidates. |
| Demand and architecture | Match capacity to demand. Consider scheduling dev environments, using supported Graviton instances, using Spot for interruption-tolerant workloads, or moving eligible S3 objects with lifecycle rules. Check retention, latency, and recovery requirements. |
| Savings Plans | Review stable, eligible compute usage after cleanup and rightsizing. Check coverage, utilization, term, existing commitments, and expected demand before an owner approves a purchase. |

Keep cost investigations read-only by default. Treat stopping, deleting, changing account-wide settings, or purchasing commitments as separate actions that need the account owner’s authorization. [EC2 lifecycle and charges](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-instance-lifecycle.html) · [AWS Compute Optimizer](https://docs.aws.amazon.com/compute-optimizer/latest/ug/what-is.html) · [AWS Savings Plans](https://docs.aws.amazon.com/savingsplans/latest/userguide/what-is-savings-plans.html)

## Build an AI assistant that can prove its answer

- Keep **Show breakdown** as a deterministic Cost Explorer path. Use Bedrock to interpret a question or summarize the report. The server chooses the AWS identity, time window, billing view, metric, and supported query dimensions. Validate tool arguments before calling AWS.
- Present the custom Bedrock tracker and the AWS-managed Ops Agent for FinOps as separate products when documenting or demonstrating them. Describe the features actually configured for each. [AWS Ops Agent for FinOps](https://aws.amazon.com/about-aws/whats-new/2026/12/aws-ops-agent-finops/)
- Return the matching report with the explanation. Require verified data before displaying cost figures or rankings. If the query fails or the question is ambiguous, explain what happened and offer the direct report. A previous report should carry a clear label if it remains visible.
- Keep the tool read-only. Treat user input and AWS response strings as data. Limit tool calls, page count, timeouts, retry attempts, and model output. Set a versioned Bedrock Guardrail for live Ask AI. The reference agent caps each request at two model calls and one validated billing tool invocation.
- Cache scoped report data to avoid repeating paid queries. Include the authorized billing scope, time period, metric, charge view, grouping, and filters in the key. Include the tenant or permissions boundary if the app supports multiple users. Use a bounded TTL and coalesce identical work when practical.
- Show request details that help explain cost. Include the source, model calls, tokens, Cost Explorer requests, and cache status. Label price estimates and name their exclusions, such as Guardrail, logging, and hosting charges. A Cost Explorer cache hit can still incur Bedrock inference costs. Forecast spend from expected traffic and current AWS rates. [Cost Explorer API pricing](https://aws.amazon.com/aws-cost-management/aws-cost-explorer/pricing/) · [Bedrock pricing](https://aws.amazon.com/bedrock/pricing/)

## Protect the billing account and deploy deliberately

- Keep sample mode usable without credentials or paid requests. Use fictional data in public screenshots, documentation, tests, and demos. Keep real bills, credentials, account IDs, private URLs, and deployment settings out of Git and public logs.
- Use the operator’s AWS CLI profile locally and a dedicated IAM execution role for Amplify. Grant only the required billing view and Bedrock model or Guardrail permissions. Keep secrets on the server. Bedrock API keys are unnecessary for this app.
- The reference app defaults to the Bedrock endpoint in **Ohio (`us-east-2`)** and the Amazon Ergo global inference profile. Check source Region, guardrail Region, IAM permissions, and data residency before choosing a profile. A global profile can process requests outside the source Region. [Amazon Ergo model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-ergo-1-0.html) · [Bedrock global cross-Region inference](https://docs.aws.amazon.com/bedrock/latest/userguide/global-cross-region-inference.html)
- Keep signed-out billing requests blocked and private responses uncached by browsers or shared HTTP caches. The shared demo passphrase and per-instance throttling suit a one-operator preview. Before wider access, add individual sign-in, server-side billing scope checks per user, and shared request limits and quotas.
- Deploy sample mode to a preview first. Verify the actual URL, configuration, and report. Test recovery in preview and verify the report again at the same URL after rollback. Remove demo resources when finished and verify what still accrues charges. [Amplify app permissions](https://docs.aws.amazon.com/amplify/latest/userguide/add-IAM-roles.html) · [Amplify rollback](https://docs.aws.amazon.com/amplify/latest/userguide/instant-rollback.html)

## Verify changes before sharing

- Start with `npm run check`, `npm test`, and `npm run build`. For UI changes, exercise **Show breakdown**, the drill-down, and **Ask AI** in sample mode.
- For billing changes, cover the exact date and charge filters, credits or negative totals, pagination limits, and error states. With authorized live access, compare a small query against an independent Cost Explorer result. Record the month, scope, metric, filter, and result used for comparison.
- For AI and auth changes, cover a model reply without a verified report, an invalid tool request, and signed-out access. Check that repeated queries reuse eligible cached reports without crossing billing scopes.
- Review the Git diff and assets for private data before publishing. In the handoff, record which checks ran, any new recurring charges or permissions, and any live data still pending.
