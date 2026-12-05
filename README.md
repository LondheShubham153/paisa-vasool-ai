# Paisa Vasool AI

Find which AWS services drove your bill, drill into the usage behind each charge, and ask Amazon Ergo to explain the results. Built for the TrainWithShubham FinOps tutorial with Next.js, AWS Cost Explorer, Amazon Bedrock, and AWS Amplify.

[Run locally](#run-locally) · [Walk through October](#walk-through-october) · [Connect your AWS account](#connect-your-aws-account) · [Deploy to Amplify](#deploy-to-amplify) · [FinOps best practices](BEST_PRACTICES.md)

![Paisa Vasool AI showing an October 2026 sample report and the Ask AI response. The sample total is $455.04 and CloudWatch is the largest charge at $167.80.](docs/images/october-ask-ai.png)

*October 2026 in sample mode. The screenshots and dollar amounts below come from the app’s fictional dataset.*

## Run locally

Use Node.js 22.12+ and npm 10+.

```sh
git clone https://github.com/LondheShubham153/paisa-vasool-ai.git
cd paisa-vasool-ai
npm ci
npm run dev -- --hostname 127.0.0.1
```

Open [localhost:3000](http://localhost:3000). Both **Show breakdown** and **Ask AI** work with sample data from a fresh clone, without AWS credentials or API calls.

## Walk through October

Choose **October 2026** and click **Show breakdown** in each charge view. Keep the month fixed and watch which service moves to the top. If October has rolled out of the picker, name **October 2026** in Ask AI to load it first.

| October 2026 sample data | Usage only | All charge types |
| --- | ---: | ---: |
| **Monthly total** | **$737.11** | **$455.04** |
| Amazon EC2 compute | **$239.75** | $143.20 |
| Amazon EKS | $190.90 | $5.38 |
| Amazon CloudWatch | $167.80 | **$167.80** |
| **Highest-cost service** | **Amazon EC2 compute** | **Amazon CloudWatch** |

In a live AWS report, **Usage only** filters to Usage records. **All charge types** also includes credits, tax, and other adjustments, so the total and service ranking can change. [How AWS presents costs and credits](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/differences-billing-data-cost-explorer-data.html)

<details>
<summary>See the October Usage only report</summary>

![October Usage only report showing $737.11 in total. EC2 compute is first at $239.75 and EKS is second at $190.90.](docs/images/october-usage-only.png)

</details>

### Find what drove the charge

Switch back to **All charge types**, click **Show breakdown**, then select **Amazon CloudWatch**. The sample drill-down shows **DataProcessing-Bytes ($102.30)** and **TimedStorage-ByteHrs ($65.50)**. Use **Copy query details** to copy the month, metric, filters, and grouping.

![Amazon CloudWatch usage-type drill-down for October 2026 with data processing and timed storage charges.](docs/images/october-cloudwatch-usage.png)

### Ask the same question in plain English

Try **“Which service cost me the most?”** with October and All charge types selected. The report uses the current selections. You can also try **“Which service cost me the most in October 2026 before credits?”** to select October and Usage only in the question itself.

**Request details** shows the source and API call count. In the sample screenshot, the source is **Sample data**, with zero Bedrock and Cost Explorer calls. In live mode, Ergo requests a read-only billing query and the app returns the matching Cost Explorer report alongside the explanation.

## Connect your AWS account

### 1. Choose a local AWS profile

Enable [Cost Explorer](https://docs.aws.amazon.com/cost-management/latest/userguide/ce-enable.html). The AWS identity you use needs `ce:GetCostAndUsage` for the billing view you want to read. Keep credentials in your AWS CLI profile, which the app's server reads through the AWS SDK.

```sh
aws login --profile paisa-dev
aws sts get-caller-identity --profile paisa-dev
```

For an existing IAM Identity Center profile, use `aws sso login --profile YOUR_PROFILE`. If you use IAM access keys, enter your own values at the `aws configure --profile paisa-dev` prompts. Run identity verification off camera when recording. [AWS SDK authentication](https://docs.aws.amazon.com/sdk-for-javascript/v3/developer-guide/getting-your-credentials.html)

### 2. Set up your local app

```sh
npm run setup:live
```

This creates a Git-ignored `.env.local` with a generated demo passphrase and a separate session-signing secret. Existing settings are safe if you run the command again. Update `AWS_PROFILE` if you chose a different profile. Restart the server, sign in with `DEMO_PASSPHRASE` from that file, and use **Show breakdown** to check your billing connection.

### 3. Turn on live Ask AI

**No Bedrock API key is needed.** The server uses your AWS CLI profile when you run locally and the app's IAM execution role on Amplify.

Create a [Bedrock Guardrail](https://docs.aws.amazon.com/bedrock/latest/userguide/guardrails.html) in the Region you plan to use and publish a version. Add its ID and numeric version to `.env.local`, then restart the server.

| Setting | Value |
| --- | --- |
| `AWS_BEDROCK_REGION` | The Region the app sends Bedrock requests to. Defaults to US East (Ohio), `us-east-2`. |
| `BEDROCK_MODEL_ID` | Defaults to `global.amazon.ergo-1.0`, the global inference profile for Amazon Ergo. Use `us.amazon.ergo-1.0` to keep inference within US Regions. |
| `BEDROCK_GUARDRAIL_ID` | Your guardrail ID. |
| `BEDROCK_GUARDRAIL_VERSION` | Published numeric guardrail version. |
| `COST_EXPLORER_METRIC` | Defaults to `UnblendedCost`. Also supports `NetUnblendedCost`. |
| `COST_EXPLORER_BILLING_VIEW_ARN` | Optional custom billing view. Leave blank to use the primary view. |

The default request starts in Ohio. The global profile lets Bedrock process inference in another supported Region. The AWS identity needs `bedrock:InvokeModel` for the inference profile and its routed model resources, and `bedrock:ApplyGuardrail` for your guardrail. Live Cost Explorer and Bedrock requests can incur charges. [Bedrock inference permissions](https://docs.aws.amazon.com/bedrock/latest/userguide/global-cross-region-inference.html) · [Cost Explorer pricing](https://aws.amazon.com/aws-cost-management/aws-cost-explorer/pricing/)

## Deploy to Amplify

Use the latest AWS CLI v2 with `aws amplifygen3 help`. Use your own deploy profile and app name.

```sh
export AWS_PROFILE=paisa-dev
aws sts get-caller-identity
aws amplifygen3 local init --app YOUR_APP_NAME
aws amplifygen3 deploy --env preview
```

A fresh deployment opens in sample mode. Amplify creates your own preview URL. The generated `amplify.jsonc` is ignored by Git in this repo. [Amplify Next.js deployment](https://docs.aws.amazon.com/amplify/latest/userguide/getting-started-next.html)

### Use a private preview for live billing

1. Assign a dedicated [runtime IAM role in full permission mode](https://docs.aws.amazon.com/amplify/latest/userguide/add-IAM-roles.html) with scoped permissions for Cost Explorer and, if needed, Bedrock.
2. Set `BILLING_MODE=live` and the settings for your billing view and model. Create a separate passphrase and session secret for the preview, each at least 32 characters, and store them as [Amplify secrets](https://docs.aws.amazon.com/amplify/latest/userguide/environment-secrets.html).
3. Redeploy, check that the preview asks for a passphrase, and run one report after signing in. Live mode is designed for one operator.

<details>
<summary>Deploy with Claude Code</summary>

Install the [AWS Amplify skill](https://docs.aws.amazon.com/amplify/latest/userguide/deploy-with-ai-agents.html).

```sh
aws agent-toolkit add-skill --skill-name aws-amplify --agent claude-code
```

Ask Claude Code to deploy the app named in your local config to `preview` and show the Visit URL.

</details>

Delete your demo preview and any dedicated demo resources when you finish.

## How the live app works

```mermaid
flowchart TD
    Browser["Browser"] --> App["Next.js server on Amplify"]
    App -->|Report query or AI billing tool| CE["AWS Cost Explorer"]
    App -->|Question and billing result| Bedrock["Amazon Ergo on Bedrock"]
    Bedrock -->|Tool request or summary| App
```

The server selects the billing scope and validates requests. Direct reports and the AI tool use the same five-minute, per-instance cache. A live AI request can make up to two model calls and one billing tool call. When the model returns an explanation without a verified report, the app directs the user back to **Show breakdown**.

## Build from this repo

Keep [BEST_PRACTICES.md](BEST_PRACTICES.md) and the [agent instructions](AGENTS.md) at your project root when using this repo as a template. `CLAUDE.md` imports the same instructions for Claude Code. The guide covers billing accuracy, tagging, optimization, AWS permissions, and AI request costs.

## Run the checks

```sh
npm run check
npm test
npm run build
```

For a browser check with Chrome installed, start the production build in sample mode.

```sh
BILLING_MODE=fixture npm run start -- --port 3048 --hostname 127.0.0.1
# In another terminal
node scripts/rehearse.mjs http://localhost:3048 test-results fixture-report
```

For private live rehearsal, the browser script reads the passphrase from the ignored `.secrets/passphrase` file. Set `AWS_CLI_PATH` and use the same `AWS_PROFILE` as your deployment to compare the top rows with a separate Cost Explorer query.
