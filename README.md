# Paisa Vasool AI

An AWS cost tracker for the TrainWithShubham FinOps tutorial. Explore costs by month, drill into a service’s usage types, and ask Amazon Ergo to explain a report. **Usage only** shows AWS Usage records before credits. **All charge types** also includes credits, tax, and other adjustments.

## Clone and run

Use Node.js 22.12+ and npm 10+.

```sh
git clone https://github.com/LondheShubham153/paisa-vasool-ai.git
cd paisa-vasool-ai
npm ci
npm run dev -- --hostname 127.0.0.1
```

Open [localhost:3000](http://localhost:3000). Select a month and use **Show breakdown**, or try **Ask AI**. Both use labeled sample data by default. This mode needs no AWS account and makes no AWS calls.

## Connect your own AWS account

### 1. Sign in with a local AWS profile

Use a named profile in your account with permission to read Cost Explorer. If your organization uses IAM Identity Center, use your existing SSO profile. Otherwise an AWS CLI login can provide temporary credentials.

```sh
aws login --profile paisa-dev
aws sts get-caller-identity --profile paisa-dev
```

If you already use IAM access keys with a named profile, enter your own values at the `aws configure --profile paisa-dev` prompts. For an existing IAM Identity Center profile, run `aws sso login --profile YOUR_PROFILE`. Keep credentials in the AWS CLI profile. The app reads them through the AWS SDK’s default credential chain. Keep identity verification off screen when recording. [AWS SDK authentication](https://docs.aws.amazon.com/sdk-for-javascript/v3/developer-guide/getting-your-credentials.html)

Enable [Cost Explorer](https://docs.aws.amazon.com/cost-management/latest/userguide/ce-enable.html) in your account. The profile needs `ce:GetCostAndUsage`. An account administrator may need to grant access to the billing view you use.

### 2. Generate your local settings

```sh
npm run setup:live
```

Open the generated, Git-ignored `.env.local`. Set `AWS_PROFILE` to your own profile if it differs from `paisa-dev`. The setup command generates a demo passphrase and a separate session-signing secret. It leaves any existing `.env.local` intact.

Restart the local server, open the app, and sign in with the `DEMO_PASSPHRASE` from that file. Choose a completed month and click **Show breakdown**. It queries your selected billing view through the server.

### 3. Enable Ask AI

Create and publish a version of a [Bedrock Guardrail](https://docs.aws.amazon.com/bedrock/latest/userguide/guardrails.html) in the Bedrock Region you will use. Add its ID and numeric version to `.env.local`, then restart the server.

| Setting | What to use |
|---|---|
| `AWS_BEDROCK_REGION` | Your Bedrock source Region. Defaults to `us-east-2`. |
| `BEDROCK_MODEL_ID` | Defaults to the global Amazon Ergo inference profile, `global.amazon.ergo-1.0`. |
| `BEDROCK_GUARDRAIL_ID` | The ID of your guardrail in that Region. |
| `BEDROCK_GUARDRAIL_VERSION` | The published numeric version. |
| `COST_EXPLORER_METRIC` | Defaults to `UnblendedCost`. Also supports `NetUnblendedCost`. |
| `COST_EXPLORER_BILLING_VIEW_ARN` | Optional custom view in your account. Leave blank for the primary view. |

The AWS identity needs `bedrock:InvokeModel` for the inference profile and the model resources it routes to, and `bedrock:ApplyGuardrail` for your guardrail. Questions such as “Which service cost me the most?” use the selected month and charge view. The request details show the model, the report cache, and an estimate for covered requests. Live Cost Explorer and Bedrock calls can incur charges. [Bedrock global inference permissions](https://docs.aws.amazon.com/bedrock/latest/userguide/global-cross-region-inference.html) · [Cost Explorer pricing](https://aws.amazon.com/aws-cost-management/aws-cost-explorer/pricing/)

## Deploy into your own Amplify account

Use the latest AWS CLI v2 with `aws amplifygen3 help`. Verify your deploy identity using your own profile, then create the local Amplify configuration with your own app name.

```sh
export AWS_PROFILE=paisa-dev
aws sts get-caller-identity
aws amplifygen3 local init --app YOUR_APP_NAME
aws amplifygen3 deploy --env preview
```

The first deploy creates a preview using sample data. The generated `amplify.jsonc` is local to your deployment and excluded from source control in this repo. [Amplify Next.js deployment](https://docs.aws.amazon.com/amplify/latest/userguide/getting-started-next.html)

For a **private preview with your own live billing data**:

1. In Amplify, assign a dedicated runtime IAM role to the app. Use [your own role in full permission mode](https://docs.aws.amazon.com/amplify/latest/userguide/add-IAM-roles.html) with scoped permissions for Cost Explorer and, if desired, Bedrock. The runtime uses that role’s credentials.
2. In the preview environment, add `BILLING_MODE=live` and any required Region, model, guardrail, metric, or billing-view settings. Set a new passphrase and session secret for the preview, separate from your local values, and store both as [Amplify secrets](https://docs.aws.amazon.com/amplify/latest/userguide/environment-secrets.html). Use a generated value of at least 32 characters for each.
3. Redeploy, then check that the preview asks for the passphrase. Sign in privately and run one report. Live mode is designed for one operator using a shared demo passphrase.

To use Claude Code for the deploy, install the [AWS Amplify skill](https://docs.aws.amazon.com/amplify/latest/userguide/deploy-with-ai-agents.html), then ask it to deploy the app named in your local config to `preview` and show the Visit URL.

```sh
aws agent-toolkit add-skill --skill-name aws-amplify --agent claude-code
```

When finished, delete your demo preview and any dedicated demo resources you no longer need.

## Run the checks

```sh
npm run check
npm test
npm run build
```

For a browser check with Chrome installed, start the production build without a live `.env.local` and try the sample-data flow.

```sh
npm run start -- --port 3048 --hostname 127.0.0.1
# In a second terminal
node scripts/rehearse.mjs http://localhost:3048 test-results fixture-report
```

For private live rehearsal, the Playwright script reads the demo passphrase from an ignored `.secrets/passphrase` file. If you set `AWS_CLI_PATH` and select the same `AWS_PROFILE` as your deployment, it compares the top rows with a separate Cost Explorer query. Rehearsal screenshots and test output are ignored by Git.
