import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const example = readFileSync(new URL("../.env.example", import.meta.url), "utf8");
const target = new URL("../.env.local", import.meta.url);
const settings = example
  .replace(/^BILLING_MODE=fixture$/m, "BILLING_MODE=live")
  .replace(/^DEMO_PASSPHRASE=$/m, () => `DEMO_PASSPHRASE=${randomBytes(24).toString("base64url")}`)
  .replace(/^DEMO_SESSION_SECRET=$/m, () => `DEMO_SESSION_SECRET=${randomBytes(32).toString("hex")}`);

try {
  writeFileSync(target, settings, { flag: "wx", mode: 0o600 });
  console.log("Created .env.local. Open it locally to review AWS_PROFILE and find your demo passphrase.");
  console.log("Set your Bedrock guardrail ID and version there to enable Ask AI.");
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  console.error(".env.local already exists. Edit your existing file to update the settings.");
  process.exitCode = 1;
}
