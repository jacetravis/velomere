/**
 * Sign-in for the app's other public addresses — server-only.
 *
 * The Grok broker only returns to the one callback the platform registered
 * (`BETTER_AUTH_URL`, the "home" origin), and session cookies are host-only.
 * So a sign-in begun on another address of this app runs the OAuth round trip
 * on the home origin and carries the new session back:
 *
 *   1. POST /api/auth/sign-in/oauth2 on the other address prepares the
 *      ordinary OAuth flow, sets a one-time browser nonce cookie, and answers
 *      with a link to the home origin.
 *   2. GET /api/auth/handoff/start on home sets the OAuth state cookie there
 *      and continues to the broker.
 *   3. The OAuth callback on home keeps the new session off that origin and
 *      sends the browser back with a short-lived, single-use code.
 *   4. GET /api/auth/handoff/finish on the other address trades the code and
 *      the nonce cookie for the session cookie.
 *
 * Nothing here reads the request host: the platform proxy rewrites it. The
 * starting address comes from the `Origin` header and then travels in
 * server-side records.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { homeOrigin, siblingOrigins } from "./app-origins.ts";
import { GROK_PROVIDERS } from "./providers.ts";

const BASE = "/api/auth";
const SIGN_IN = `${BASE}/sign-in/oauth2`;
const CALLBACK = `${BASE}/oauth2/callback/`;
const HANDOFF = `${BASE}/handoff/`;
const START = `${HANDOFF}start`;
const DONE = `${HANDOFF}done`;
const FINISH = `${HANDOFF}finish`;

export const HANDOFF_NONCE_COOKIE = "__Host-velomere-handoff";
const START_TTL_S = 120;
const FLOW_TTL_S = 600;
const GRANT_TTL_S = 60;
const TOKEN = /^[A-Za-z0-9_-]{20,128}$/;

type Verification = { value: string; expiresAt: Date | string };

/** The slice of the Better Auth instance this flow uses. */
export type HandoffAuth = {
  handler: (request: Request) => Promise<Response>;
  $context: Promise<{
    authCookies: {
      sessionToken: { name: string };
      sessionData: { name: string };
      dontRememberToken: { name: string };
    };
    createAuthCookie: (name: string) => { name: string };
    internalAdapter: {
      createVerificationValue: (data: {
        identifier: string;
        value: string;
        expiresAt: Date;
      }) => Promise<unknown>;
      findVerificationValue: (identifier: string) => Promise<Verification | null>;
      consumeVerificationValue: (identifier: string) => Promise<Verification | null>;
      findSession: (token: string) => Promise<{ session: { expiresAt: Date | string } } | null>;
      deleteSession: (token: string) => Promise<void>;
    };
  }>;
};

type Flow = {
  origin: string;
  challenge: string;
  returnTo: string;
  errorTo: string;
};
type Opening = Flow & { url: string; cookies: string[] };
type Grant = Flow & { token: string; cookies: string[] };

const randomToken = () => randomBytes(32).toString("base64url");
const digest = (value: string) => createHash("sha256").update(value).digest("base64url");

function same(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function cookie(name: string, value: string, maxAge: number) {
  return `${name}=${value}; Max-Age=${maxAge}; Path=/; HttpOnly; Secure; SameSite=Lax`;
}

function requestCookies(request: Request): Map<string, string> {
  const jar = new Map<string, string>();
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const name = part.slice(0, eq).trim();
    if (!jar.has(name)) jar.set(name, part.slice(eq + 1).trim());
  }
  return jar;
}

const cookieName = (setCookie: string) => setCookie.slice(0, setCookie.indexOf("=")).trim();
const cookieValue = (setCookie: string) =>
  setCookie
    .slice(setCookie.indexOf("=") + 1)
    .split(";")[0]
    .trim();

function privateHeaders(extra: Record<string, string> = {}) {
  return new Headers({ "cache-control": "no-store", "referrer-policy": "no-referrer", ...extra });
}

function redirect(location: string, cookies: string[] = []) {
  const headers = privateHeaders({ location });
  for (const value of cookies) headers.append("set-cookie", value);
  return new Response(null, { status: 302, headers });
}

function json(body: unknown, status = 200, cookies: string[] = []) {
  const headers = privateHeaders({ "content-type": "application/json" });
  for (const value of cookies) headers.append("set-cookie", value);
  return new Response(JSON.stringify(body), { status, headers });
}

/** A path on `origin`, or null when the value points anywhere else. */
export function localPath(value: unknown, origin: string): string | null {
  if (value === undefined || value === null || value === "") return "/";
  if (typeof value !== "string" || value.length > 2000) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return null;
  if (!value.startsWith("/") && !value.startsWith(`${origin}/`) && value !== origin) return null;
  let url: URL;
  try {
    url = new URL(value, origin);
  } catch {
    return null;
  }
  if (url.origin !== origin || url.pathname.startsWith("//")) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}

function withError(origin: string, path: string, code: string) {
  const url = new URL(path, origin);
  url.searchParams.set("error", /^[\w.-]{1,80}$/.test(code) ? code : "sign_in_failed");
  return url.href;
}

/** Headers worth carrying into an internal Better Auth call. */
function carried(request: Request) {
  const headers = new Headers();
  for (const name of ["x-forwarded-for", "x-real-ip", "user-agent", "accept-language"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  return headers;
}

export function createOriginHandoff(auth: HandoffAuth, baseURL: string | null | undefined) {
  const home = homeOrigin(baseURL);
  const siblings = siblingOrigins(baseURL);

  async function store() {
    const context = await auth.$context;
    const adapter = context.internalAdapter;
    const read = <T extends Flow>(row: Verification | null): T | null => {
      if (!row || new Date(row.expiresAt).getTime() <= Date.now()) return null;
      try {
        const data = JSON.parse(row.value) as T;
        return siblings.includes(data.origin) ? data : null;
      } catch {
        return null;
      }
    };
    return {
      context,
      adapter,
      put: (key: string, data: Flow, ttl: number) =>
        adapter.createVerificationValue({
          identifier: `velomere-handoff:${key}`,
          value: JSON.stringify(data),
          expiresAt: new Date(Date.now() + ttl * 1000),
        }),
      find: async <T extends Flow>(key: string) =>
        read<T>(await adapter.findVerificationValue(`velomere-handoff:${key}`)),
      take: async <T extends Flow>(key: string) =>
        read<T>(await adapter.consumeVerificationValue(`velomere-handoff:${key}`)),
    };
  }

  async function begin(request: Request, origin: string): Promise<Response> {
    const site = request.headers.get("sec-fetch-site");
    if (site && site !== "same-origin") {
      return json({ message: "Invalid origin", code: "INVALID_ORIGIN" }, 403);
    }
    if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
      return json({ message: "Unsupported content type" }, 415);
    }
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const providerId = body?.providerId;
    if (
      typeof providerId !== "string" ||
      !GROK_PROVIDERS.some((p) => p.providerId === providerId)
    ) {
      return json({ message: "Unknown sign-in provider" }, 400);
    }
    const returnTo = localPath(body?.callbackURL, origin);
    const errorTo = localPath(body?.errorCallbackURL, origin);
    if (!returnTo || !errorTo) {
      return json({ message: "Invalid callbackURL", code: "INVALID_CALLBACK_URL" }, 403);
    }
    // The OAuth state is made once, here, so opening the start link twice
    // (the client can navigate twice) leads to the same broker request.
    const headers = carried(request);
    headers.set("content-type", "application/json");
    headers.set("origin", home!);
    const response = await auth.handler(
      new Request(`${home}${SIGN_IN}`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          providerId,
          callbackURL: `${home}${DONE}`,
          errorCallbackURL: `${home}${DONE}?failed=1`,
        }),
      }),
    );
    if (!response.ok) return response;
    const started = (await response.json().catch(() => null)) as { url?: string } | null;
    const state = started?.url ? new URL(started.url).searchParams.get("state") : null;
    if (!started?.url || !state || !TOKEN.test(state)) {
      return json({ message: "Sign-in failed" }, 502);
    }

    const nonce = randomToken();
    const id = randomToken();
    const flow: Flow = { origin, challenge: digest(nonce), returnTo, errorTo };
    const opening: Opening = {
      ...flow,
      url: started.url,
      cookies: response.headers.getSetCookie(),
    };
    const { put } = await store();
    await put(`flow:${digest(state)}`, flow, FLOW_TTL_S);
    await put(`start:${digest(id)}`, opening, START_TTL_S);
    return json(
      { url: `${home}${START}?flow=${id}`, redirect: body?.disableRedirect !== true },
      200,
      [cookie(HANDOFF_NONCE_COOKIE, nonce, FLOW_TTL_S)],
    );
  }

  async function start(url: URL): Promise<Response> {
    const id = url.searchParams.get("flow") ?? "";
    const { find } = await store();
    // Left readable until it expires: the client may navigate here twice.
    const opening = TOKEN.test(id) ? await find<Opening>(`start:${digest(id)}`) : null;
    if (!opening) return redirect("/?error=sign_in_expired");
    return redirect(opening.url, opening.cookies);
  }

  async function callback(request: Request, url: URL): Promise<Response> {
    const state = url.searchParams.get("state") ?? "";
    if (!TOKEN.test(state)) return auth.handler(request);
    const db = await store();
    const flow = await db.take<Flow>(`flow:${digest(state)}`);
    if (!flow) return auth.handler(request);

    // Only the OAuth state goes through, so a session already open on the
    // home origin is neither read nor replaced.
    const stateName = db.context.createAuthCookie("state").name;
    const stateValue = requestCookies(request).get(stateName);
    const headers = carried(request);
    if (stateValue) headers.set("cookie", `${stateName}=${stateValue}`);
    const fail = (code: string, cookies: string[] = []) =>
      redirect(withError(flow.origin, flow.errorTo, code), cookies);

    let response: Response;
    try {
      response = await auth.handler(
        new Request(`${home}${url.pathname}${url.search}`, { headers }),
      );
    } catch (error) {
      console.error("[auth-handoff] callback failed", error);
      return fail("sign_in_failed");
    }
    const set = response.headers.getSetCookie();
    const cleared = set.filter((value) => cookieName(value) === stateName);
    const session = set.filter((value) => cookieName(value) !== stateName);
    const location = new URL(response.headers.get("location") ?? "/", home!);
    const minted = session.find(
      (value) =>
        cookieName(value) === db.context.authCookies.sessionToken.name && cookieValue(value),
    );
    if (location.pathname !== DONE || location.searchParams.has("failed") || !minted) {
      return fail(location.searchParams.get("error") ?? "sign_in_failed", cleared);
    }

    const signed = decodeURIComponent(cookieValue(minted));
    const token = signed.slice(0, signed.lastIndexOf("."));
    const code = randomToken();
    const grant: Grant = { ...flow, token, cookies: session };
    try {
      await db.put(`grant:${digest(code)}`, grant, GRANT_TTL_S);
    } catch (error) {
      console.error("[auth-handoff] could not store grant", error);
      await db.adapter.deleteSession(token).catch(() => undefined);
      return fail("sign_in_failed", cleared);
    }
    return redirect(`${flow.origin}${FINISH}?code=${code}`, cleared);
  }

  async function finish(request: Request, url: URL): Promise<Response> {
    const code = url.searchParams.get("code") ?? "";
    const nonce = requestCookies(request).get(HANDOFF_NONCE_COOKIE) ?? "";
    const expired = redirect("/?error=sign_in_expired");
    if (!TOKEN.test(code) || !TOKEN.test(nonce)) return expired;

    const db = await store();
    const key = `grant:${digest(code)}`;
    const seen = await db.find<Grant>(key);
    // Checked before consuming, so a stray request cannot burn the code.
    if (!seen || !same(seen.challenge, digest(nonce))) return expired;
    const grant = await db.take<Grant>(key);
    if (!grant) return expired;

    const live = await db.adapter.findSession(grant.token);
    if (!live || new Date(live.session.expiresAt).getTime() <= Date.now()) return expired;

    const names = new Set(grant.cookies.map(cookieName));
    const { sessionData, dontRememberToken } = db.context.authCookies;
    const stale = [...requestCookies(request).keys()].filter(
      (name) =>
        !names.has(name) &&
        (name === dontRememberToken.name ||
          name === sessionData.name ||
          name.startsWith(`${sessionData.name}.`)),
    );
    return redirect(grant.returnTo, [
      ...grant.cookies,
      ...stale.map((name) => cookie(name, "", 0)),
      cookie(HANDOFF_NONCE_COOKIE, "", 0),
    ]);
  }

  return async function handle(request: Request): Promise<Response> {
    if (!home) return auth.handler(request);
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "");

    if (request.method === "POST" && path === SIGN_IN) {
      const origin = request.headers.get("origin") ?? "";
      return siblings.includes(origin) ? begin(request, origin) : auth.handler(request);
    }
    if (request.method === "GET") {
      if (path.startsWith(CALLBACK)) return callback(request, url);
      if (path === START) return start(url);
      if (path === FINISH) return finish(request, url);
      // Reached only when someone names this path in an ordinary sign-in.
      if (path === DONE) return redirect("/");
    }
    return auth.handler(request);
  };
}
