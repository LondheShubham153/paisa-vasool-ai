import { NextRequest, NextResponse } from "next/server";
import { checkPassphrase, jsonFromSameSite, SESSION_COOKIE, SESSION_SECONDS, signSession } from "../../../lib/auth";
import { billingMode } from "../../../lib/config";

export const runtime = "nodejs";

function clear(response: NextResponse) {
  response.cookies.delete(SESSION_COOKIE);
  return response;
}

export async function POST(request: NextRequest) {
  if (!jsonFromSameSite(request)) return NextResponse.json({ error: "Unsupported request." }, { status: 415 });
  const raw = await request.text();
  if (raw.length > 384) return NextResponse.json({ error: "Request too large." }, { status: 413 });
  let input: Record<string, unknown> | null;
  try {
    input = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (input?.action === "signout") return clear(NextResponse.json({ ok: true }));
  const password = process.env.DEMO_PASSPHRASE;
  const secret = process.env.DEMO_SESSION_SECRET;
  if (billingMode() !== "live" || !secret || secret.length < 32 || !password || password.length < 32) {
    return NextResponse.json({ error: "Demo sign-in is unavailable." }, { status: 503 });
  }
  if (typeof input?.passphrase !== "string" || !checkPassphrase(input.passphrase, password)) {
    return NextResponse.json({ error: "That passphrase didn’t match." }, { status: 401 });
  }
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE, signSession(secret, Date.now() + SESSION_SECONDS * 1000), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" && request.nextUrl.hostname !== "localhost",
    sameSite: "strict",
    path: "/",
    maxAge: SESSION_SECONDS,
  });
  return response;
}
