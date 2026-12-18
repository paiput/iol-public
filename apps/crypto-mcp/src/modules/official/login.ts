import { isTailnetIp, tailnetAddress } from "../../shared/network.js";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { auth } from "@modelcontextprotocol/sdk/client/auth.js";
import { oauthProvider, officialFetch, officialUrl, sessionFile } from "./oauth.js";

export async function login() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No OAuth callback address.");
  const tailnet = tailnetAddress();
  const listeners = [server];
  const host = (tailnet ?? "127.0.0.1") + ":" + address.port;
  const origin = "http://" + host;
  const state = randomBytes(32).toString("base64url");
  const startPath = "/connect/" + randomBytes(18).toString("hex");
  let redirect: URL | undefined;
  const provider = oauthProvider(sessionFile, origin + "/callback", {
    state,
    start(url) {
      redirect = url;
    },
  });
  const options = { serverUrl: officialUrl, fetchFn: officialFetch };
  try {
    if (tailnet) {
      const remote = createServer();
      listeners.push(remote);
      remote.listen(address.port, tailnet);
      await once(remote, "listening");
    }
    await auth(provider, options);
    if (!redirect) throw new Error("Missing authorization URL.");
    console.error("Complete authorization at " + origin + startPath);
    await new Promise<void>((resolve, reject) => {
      let pending = false;
      const timeout = setTimeout(() => reject(new Error("Authorization expired.")), 15 * 60_000);
      server.once("close", () => clearTimeout(timeout));
      for (const listener of listeners)
        listener.on("request", (request, response) => {
          response.setHeader("Cache-Control", "no-store");
          response.setHeader("Referrer-Policy", "no-referrer");
          response.setHeader("Content-Type", "text/plain; charset=utf-8");
          const localHost = request.socket.localAddress + ":" + address.port;
          if (
            request.method !== "GET" ||
            request.headers.host !== localHost ||
            pending ||
            (request.socket.localAddress !== "127.0.0.1" &&
              !isTailnetIp(request.socket.remoteAddress ?? ""))
          ) {
            response.writeHead(403).end();
            return;
          }
          if (request.url === startPath && redirect) {
            response.writeHead(302, { Location: redirect.href }).end();
            return;
          }
          if (localHost !== host || !request.url?.startsWith("/callback?")) {
            response.writeHead(400).end();
            return;
          }
          const url = new URL(request.url, origin);
          const code = url.searchParams.get("code");
          const issuer = url.searchParams.get("iss");
          if (
            url.origin !== origin ||
            url.pathname !== "/callback" ||
            url.searchParams.get("state") !== state ||
            (issuer !== null && issuer !== officialUrl)
          ) {
            response.writeHead(400).end();
            return;
          }
          pending = true;
          if (!code) {
            response.writeHead(400).end("No se autorizó el acceso.");
            reject(new Error("Authorization declined."));
            return;
          }
          auth(provider, { ...options, authorizationCode: code })
            .then((result) => {
              if (result !== "AUTHORIZED") throw new Error("Authorization failed.");
              response.end("IOL quedó conectado. Podés cerrar esta pestaña.");
              resolve();
            })
            .catch(() => {
              response.writeHead(400).end("No se pudo completar la conexión.");
              reject(new Error("Token exchange failed."));
            });
        });
    });
  } finally {
    for (const listener of listeners) listener.close();
  }
}
