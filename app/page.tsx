import { cookies } from "next/headers";
import { isAuthorized, SESSION_COOKIE } from "../lib/auth";
import { billingMode } from "../lib/config";
import { REHEARSAL_UI_ERROR } from "../lib/rehearsal";
import { availableMonths } from "../lib/cost-report";
import { Workspace } from "./workspace";

export const dynamic = "force-dynamic";

export default async function Home() {
  const mode = billingMode();
  const cookie = (await cookies()).get(SESSION_COOKIE)?.value;
  const signedIn = mode === "fixture" || isAuthorized(cookie, process.env.DEMO_SESSION_SECRET);

  return <Workspace mode={mode} initiallySignedIn={signedIn} rehearsalError={REHEARSAL_UI_ERROR} months={availableMonths()} />;
}
