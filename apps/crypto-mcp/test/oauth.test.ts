import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmodSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { auth } from "@modelcontextprotocol/sdk/client/auth.js";
import {
  loadSession,
  oauthProvider,
  officialUrl,
  officialFetch,
} from "../src/modules/official/oauth.js";

test("OAuth uses PKCE and persists only issuer-bound credentials with private permissions", async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "iol-oauth-test-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = join(directory, "session.json");
  const redirectUrl = "http://100.95.108.125:5000/callback";
  const redirects: URL[] = [];
  const provider = oauthProvider(file, redirectUrl, {
    state: "test-state",
    start: (url) => redirects.push(url),
  });
  const options = {
    serverUrl: officialUrl,
    fetchFn: async (url: string | URL, init?: RequestInit) => {
      const endpoint = new URL(url);
      assert.equal(endpoint.origin, officialUrl);
      switch (endpoint.pathname) {
        case "/.well-known/oauth-protected-resource":
          return Response.json({ resource: officialUrl, authorization_servers: [officialUrl] });
        case "/.well-known/oauth-authorization-server":
          return Response.json({
            issuer: officialUrl,
            authorization_endpoint: officialUrl + "/authorize",
            token_endpoint: officialUrl + "/token",
            registration_endpoint: officialUrl + "/register",
            response_types_supported: ["code"],
            grant_types_supported: ["authorization_code", "refresh_token"],
            code_challenge_methods_supported: ["S256"],
            token_endpoint_auth_methods_supported: ["none"],
          });
        case "/register":
          return Response.json(
            {
              client_id: "mcp-client",
              redirect_uris: [redirectUrl],
              token_endpoint_auth_method: "none",
            },
            { status: 201 },
          );
        case "/token": {
          const params = new URLSearchParams(String(init?.body));
          assert.equal(params.get("resource"), officialUrl);
          const verifier = params.get("code_verifier");
          assert.ok(verifier);
          assert.equal(
            createHash("sha256").update(verifier).digest("base64url"),
            redirects[0].searchParams.get("code_challenge"),
          );
          return Response.json({
            access_token: "test-access",
            token_type: "Bearer",
            refresh_token: "test-refresh",
            expires_in: 3600,
          });
        }
        default:
          throw new Error("Unexpected OAuth request");
      }
    },
  };
  assert.equal(await auth(provider, options), "REDIRECT");
  assert.equal(redirects[0].searchParams.get("state"), "test-state");
  assert.equal(
    await auth(provider, { ...options, authorizationCode: "authorization-code" }),
    "AUTHORIZED",
  );
  assert.equal(loadSession(file).tokens.access_token, "test-access");
  assert.equal(loadSession(file).redirectUrl, redirectUrl);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.throws(() => officialFetch("https://example.com"));
  const saved = loadSession(file);
  for (const host of ["192.168.1.1", "100.63.255.255", "100.128.0.1", "100.95.108.125.example.com"]) {
    writeFileSync(file, JSON.stringify({ ...saved, redirectUrl: `http://${host}:5000/callback` }));
    assert.throws(() => loadSession(file));
  }
  writeFileSync(file, JSON.stringify({ ...saved, redirectUrl: "http://127.0.0.1:5000/callback" }));
  assert.equal(loadSession(file).tokens.access_token, "test-access");
  chmodSync(file, 0o644);
  assert.throws(() => loadSession(file));
});
