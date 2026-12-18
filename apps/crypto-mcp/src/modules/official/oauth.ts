import { isTailnetIp } from "../../shared/network.js";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import type { OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import {
  OAuthClientInformationSchema,
  OAuthTokensSchema,
} from "@modelcontextprotocol/sdk/shared/auth.js";
import { z } from "zod";

export const officialUrl = "https://mcp.invertironline.com";
export const sessionFile = join(homedir(), ".config", "iol", "crypto-mcp", "official.json");
const issuer = z.enum([officialUrl, officialUrl + "/"]);
const savedSchema = z.object({
  client: OAuthClientInformationSchema.extend({ issuer }),
  tokens: OAuthTokensSchema.extend({ issuer }),
  redirectUrl: z.url().refine((value) => {
    const url = new URL(value);
    return (
      (url.hostname === "127.0.0.1" || isTailnetIp(url.hostname)) &&
      !!url.port &&
      value === "http://" + url.host + "/callback"
    );
  }),
});

export function officialFetch(url: string | URL, init?: RequestInit) {
  if (new URL(url).origin !== officialUrl) throw new Error("Unexpected OAuth origin.");
  return fetch(url, { ...init, redirect: "error" });
}

export function loadSession(file: string) {
  const stat = statSync(file);
  if (!stat.isFile() || (stat.mode & 0o077) !== 0)
    throw new Error("Expected a private OAuth session file.");
  return savedSchema.parse(JSON.parse(readFileSync(file, "utf8")));
}

export function oauthProvider(
  file: string,
  redirectUrl: string,
  login?: { start: (url: URL) => void; state: string },
): OAuthClientProvider {
  const saved = login ? undefined : loadSession(file);
  let client = saved?.client;
  let tokens = saved?.tokens;
  let verifier: string | undefined;
  return {
    redirectUrl,
    clientMetadata: {
      client_name: "Inversiones y cripto",
      redirect_uris: [redirectUrl],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    clientInformation: () => client,
    saveClientInformation(data) {
      client = savedSchema.shape.client.parse(data);
    },
    tokens: () => tokens,
    saveTokens(data) {
      const session = savedSchema.parse({ client, redirectUrl, tokens: data });
      const temp = file + "." + randomUUID();
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      writeFileSync(temp, JSON.stringify(session), { flag: "wx", mode: 0o600 });
      renameSync(temp, file);
      tokens = session.tokens;
    },
    state: () => login?.state ?? randomBytes(32).toString("base64url"),
    redirectToAuthorization(url) {
      if (!login || url.origin !== officialUrl) throw new Error("Interactive login required.");
      login.start(url);
    },
    saveCodeVerifier(value) {
      verifier = value;
    },
    codeVerifier() {
      if (!verifier) throw new Error("Missing PKCE verifier.");
      return verifier;
    },
  };
}
