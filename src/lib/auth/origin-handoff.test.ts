import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { bearer, genericOAuth } from "better-auth/plugins";
import { APP_ORIGINS, homeOrigin, siblingOrigins } from "./app-origins.ts";
import { createOriginHandoff, HANDOFF_NONCE_COOKIE, localPath } from "./origin-handoff.server.ts";

const GROK = "https://velomere.grok.me";
const APEX = "https://velomere.is";
const WWW = "https://www.velomere.is";
const SESSION = "__Host-grok-auth.session_token";

let issuer = "";
const exchanged: string[] = [];
const broker = createServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    res.setHeader("content-type", "application/json");
    if (req.url === "/token") {
      const form = new URLSearchParams(body);
      if (form.get("code") === "bad") {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "invalid_grant" }));
        return;
      }
      exchanged.push(form.get("redirect_uri") ?? "");
      res.end(
        JSON.stringify({ access_token: form.get("code"), token_type: "Bearer", expires_in: 3600 }),
      );
      return;
    }
    const who = String(req.headers.authorization).split(" ")[1];
    res.end(
      JSON.stringify({ sub: who, email: `${who}@example.com`, email_verified: true, name: who }),
    );
  });
});
before(async () => {
  await new Promise<void>((resolve) => broker.listen(0, "127.0.0.1", resolve));
  issuer = `http://127.0.0.1:${(broker.address() as AddressInfo).port}`;
});
after(() => broker.close());

function setup(home = GROK) {
  const db: Record<string, Record<string, unknown>[]> = {
    user: [],
    session: [],
    account: [],
    verification: [],
  };
  const auth = betterAuth({
    baseURL: home,
    secret: "test-secret-test-secret-test-secret-1234",
    database: memoryAdapter(db),
    trustedOrigins: [home, ...siblingOrigins(home)],
    logger: { disabled: true },
    session: { cookieCache: { enabled: true, maxAge: 300 } },
    advanced: {
      useSecureCookies: false,
      disableOriginCheck: false,
      disableCSRFCheck: false,
      defaultCookieAttributes: { secure: true, sameSite: "lax", path: "/" },
      cookies: {
        session_token: { name: SESSION },
        session_data: { name: "__Host-grok-auth.session_data" },
      },
    },
    plugins: [
      genericOAuth({
        config: ["grok-google", "grok-x"].map((providerId) => ({
          providerId,
          clientId: "client",
          clientSecret: "secret",
          authorizationUrl: `${issuer}/authorize`,
          tokenUrl: `${issuer}/token`,
          userInfoUrl: `${issuer}/userinfo`,
        })),
      }),
      bearer(),
    ],
  });
  const handle = createOriginHandoff(auth, home);

  function browser() {
    const jars = new Map<string, Map<string, string>>();
    const jar = (origin: string) => {
      if (!jars.has(origin)) jars.set(origin, new Map());
      return jars.get(origin)!;
    };
    async function go(target: string, body?: unknown) {
      const url = new URL(target);
      const headers = new Headers();
      const cookies = [...jar(url.origin)].map(([k, v]) => `${k}=${v}`).join("; ");
      if (cookies) headers.set("cookie", cookies);
      if (body !== undefined) {
        headers.set("origin", url.origin);
        headers.set("content-type", "application/json");
        headers.set("sec-fetch-site", "same-origin");
      }
      // The platform proxy rewrites the host before the app sees it.
      const response = await handle(
        new Request(`https://internal.vercel.app${url.pathname}${url.search}`, {
          method: body === undefined ? "GET" : "POST",
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
        }),
      );
      for (const line of response.headers.getSetCookie()) {
        const [pair] = line.split(";");
        const eq = pair.indexOf("=");
        if (/max-age=0/i.test(line) || !pair.slice(eq + 1))
          jar(url.origin).delete(pair.slice(0, eq));
        else jar(url.origin).set(pair.slice(0, eq), pair.slice(eq + 1));
      }
      const location = response.headers.get("location");
      return { response, next: location ? new URL(location, url).href : "" };
    }
    async function begin(origin: string, providerId = "grok-google") {
      const { response } = await go(`${origin}/api/auth/sign-in/oauth2`, {
        providerId,
        callbackURL: "/journal",
        errorCallbackURL: "/",
      });
      assert.equal(response.status, 200);
      const { url } = (await response.json()) as { url: string };
      return origin === home ? url : (await go(url)).next;
    }
    function back(authorize: string, query: Record<string, string>) {
      const params = new URL(authorize).searchParams;
      const target = new URL(params.get("redirect_uri")!);
      target.searchParams.set("state", params.get("state")!);
      for (const [k, v] of Object.entries(query)) target.searchParams.set(k, v);
      return go(target.href);
    }
    async function who(origin: string) {
      const { response } = await go(`${origin}/api/auth/get-session`);
      return ((await response.json()) as { user?: { email: string } } | null)?.user?.email ?? null;
    }
    return { go, begin, back, who, jar };
  }
  return { db, handle, browser };
}

describe("sign-in across the app's addresses", () => {
  it("trusts only the three listed addresses, and only when deployed", () => {
    assert.deepEqual([...APP_ORIGINS].sort(), [APEX, GROK, WWW].sort());
    assert.equal(homeOrigin(`${GROK}/`), GROK);
    assert.deepEqual(siblingOrigins(GROK).sort(), [APEX, WWW].sort());
    assert.deepEqual(siblingOrigins(undefined), []);
    assert.deepEqual(siblingOrigins("https://other.grok.me"), []);
  });

  for (const home of APP_ORIGINS) {
    for (const origin of APP_ORIGINS) {
      it(`signs in and out on ${origin} with ${home} registered`, async () => {
        const b = setup(home).browser();
        const authorize = await b.begin(origin, "grok-x");
        assert.equal(
          new URL(authorize).searchParams.get("redirect_uri"),
          `${home}/api/auth/oauth2/callback/grok-x`,
        );
        let step = await b.back(authorize, { code: "reader" });
        assert.equal(exchanged.at(-1), `${home}/api/auth/oauth2/callback/grok-x`);
        if (origin !== home) {
          assert.ok(step.next.startsWith(`${origin}/api/auth/handoff/finish?code=`));
          assert.equal(b.jar(home).size, 0);
          step = await b.go(step.next);
        }
        assert.equal(step.next, `${origin}/journal`);
        assert.equal(await b.who(origin), "reader@example.com");
        assert.equal(b.jar(origin).has(HANDOFF_NONCE_COOKIE), false);
        assert.equal((await b.go(`${origin}/api/auth/sign-out`, {})).response.status, 200);
        assert.equal(await b.who(origin), null);
      });
    }
  }

  it("gives the same answer when the start link is opened twice", async () => {
    const b = setup().browser();
    const { response } = await b.go(`${APEX}/api/auth/sign-in/oauth2`, {
      providerId: "grok-google",
    });
    const { url } = (await response.json()) as { url: string };
    const [one, two] = await Promise.all([b.go(url), b.go(url)]);
    assert.equal(one.next, two.next);
    assert.equal((await b.go((await b.back(one.next, { code: "reader" })).next)).next, `${APEX}/`);
  });

  it("leaves a session already open on the registered address alone", async () => {
    const b = setup().browser();
    await b.back(await b.begin(GROK), { code: "first" });
    await b.go((await b.back(await b.begin(APEX), { code: "second" })).next);
    assert.equal(await b.who(GROK), "first@example.com");
    assert.equal(await b.who(APEX), "second@example.com");
  });

  it("refuses the code in another browser and on a second use", async () => {
    const app = setup();
    const owner = app.browser();
    const stranger = app.browser();
    await stranger.begin(APEX);
    const nonce = owner.jar(APEX);
    const { next } = await owner.back(await owner.begin(APEX), { code: "reader" });
    const kept = nonce.get(HANDOFF_NONCE_COOKIE)!;
    assert.equal((await stranger.go(next)).next, `${APEX}/?error=sign_in_expired`);
    assert.equal(await stranger.who(APEX), null);
    assert.equal((await owner.go(next)).next, `${APEX}/journal`);
    owner.jar(APEX).clear();
    owner.jar(APEX).set(HANDOFF_NONCE_COOKIE, kept);
    assert.equal((await owner.go(next)).next, `${APEX}/?error=sign_in_expired`);
    assert.equal(await owner.who(APEX), null);
  });

  it("refuses an expired code", async () => {
    const app = setup();
    const b = app.browser();
    const { next } = await b.back(await b.begin(APEX), { code: "reader" });
    for (const row of app.db.verification) row.expiresAt = new Date(Date.now() - 1000);
    assert.equal((await b.go(next)).next, `${APEX}/?error=sign_in_expired`);
  });

  it("returns to the starting address when sign-in fails", async () => {
    const b = setup().browser();
    assert.equal(
      (await b.back(await b.begin(WWW), { error: "access_denied" })).next,
      `${WWW}/?error=access_denied`,
    );
    assert.equal(
      (await b.back(await b.begin(WWW), { code: "bad" })).next,
      `${WWW}/?error=oauth_code_verification_failed`,
    );
    const authorize = await b.begin(WWW);
    b.jar(GROK).clear();
    assert.equal(
      (await b.back(authorize, { code: "reader" })).next,
      `${WWW}/?error=state_mismatch`,
    );
    assert.equal(await b.who(WWW), null);
  });

  it("still rejects other origins, cross-site starts, and outside return paths", async () => {
    const { handle, browser } = setup();
    const post = (headers: Record<string, string>, body: object) =>
      handle(
        new Request(`${APEX}/api/auth/sign-in/oauth2`, {
          method: "POST",
          headers: { "content-type": "application/json", cookie: "a=b", ...headers },
          body: JSON.stringify({ providerId: "grok-google", ...body }),
        }),
      );
    assert.equal((await post({ origin: "https://evil.example" }, {})).status, 403);
    assert.equal((await post({ origin: "http://velomere.is" }, {})).status, 403);
    assert.equal((await post({ origin: APEX, "sec-fetch-site": "cross-site" }, {})).status, 403);
    assert.equal(
      (await post({ origin: APEX }, { callbackURL: "https://evil.example/" })).status,
      403,
    );
    assert.equal((await post({ origin: APEX }, { providerId: "nope" })).status, 400);
    for (const bad of [
      "//evil.example",
      "/\\evil.example",
      "/.//evil.example",
      "https://velomere.is.evil.example/",
      "javascript:alert(1)",
    ]) {
      assert.equal(localPath(bad, APEX), null, bad);
    }
    assert.equal(localPath(`${APEX}/deck?x=1`, APEX), "/deck?x=1");
    assert.equal(
      (await browser().go(`${GROK}/api/auth/handoff/start?flow=unknown`)).next,
      `${GROK}/?error=sign_in_expired`,
    );
  });

  it("passes everything through when no address is registered", async () => {
    const auth = {
      handler: async () => new Response("direct"),
      $context: new Promise<never>(() => {}),
    };
    const handle = createOriginHandoff(auth, undefined);
    const response = await handle(
      new Request(`${APEX}/api/auth/sign-in/oauth2`, { method: "POST", headers: { origin: APEX } }),
    );
    assert.equal(await response.text(), "direct");
  });
});
