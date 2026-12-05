import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "paisa_session";
export const SESSION_SECONDS = 8 * 60 * 60;

function equal(a: string, b: string): boolean {
  return timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
}

export function checkPassphrase(candidate: string, configured: string | undefined): boolean {
  return Boolean(configured && configured.length >= 32 && candidate.length <= 160 && equal(candidate, configured));
}

export function signSession(secret: string, expiry: number): string {
  const payload = String(expiry);
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

export function isAuthorized(cookie: string | undefined, secret: string | undefined, now = Date.now()): boolean {
  if (!cookie || !secret || secret.length < 32 || cookie.length > 96) return false;
  const [expiryText, signature] = cookie.split(".");
  const expiry = Number(expiryText);
  return Boolean(signature && Number.isSafeInteger(expiry) && now < expiry && equal(cookie, signSession(secret, expiry)));
}

export function jsonFromSameSite(request: Request): boolean {
  const fetchSite = request.headers.get("sec-fetch-site");
  return fetchSite !== "cross-site" && fetchSite !== "same-site"
    && request.headers.get("content-type")?.split(";")[0]?.trim() === "application/json";
}
