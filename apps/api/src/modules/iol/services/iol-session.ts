import { readRequiredEnv } from "../../../shared/env.js";
import { IolRequestError } from "../errors.js";
import { parseSession } from "../parsers.js";
import type { IolSession } from "../types.js";

const IOL_TOKEN_URL = "https://api.invertironline.com/token";
const EXPIRY_SAFETY_MARGIN_MILLISECONDS = 60_000;

let currentSession: IolSession | undefined;
let pendingRenewal: Promise<IolSession> | undefined;

export async function getAccessToken(): Promise<string> {
  if (currentSession && isStillValid(currentSession.accessTokenExpiresAt)) {
    return currentSession.accessToken;
  }

  pendingRenewal ??= renewSession(currentSession).finally(() => {
    pendingRenewal = undefined;
  });
  currentSession = await pendingRenewal;
  return currentSession.accessToken;
}

export function invalidateSession(): void {
  currentSession = undefined;
}

async function renewSession(previousSession: IolSession | undefined): Promise<IolSession> {
  if (previousSession && isStillValid(previousSession.refreshTokenExpiresAt)) {
    try {
      return await requestSession({
        grant_type: "refresh_token",
        refresh_token: previousSession.refreshToken,
      });
    } catch (error) {
      console.warn("IOL token refresh failed, logging in with credentials", error);
    }
  }

  return requestSession({
    grant_type: "password",
    username: readRequiredEnv("IOL_USERNAME"),
    password: readRequiredEnv("IOL_PASSWORD"),
  });
}

async function requestSession(form: Record<string, string>): Promise<IolSession> {
  const requestedAt = Date.now();
  const response = await fetch(IOL_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form),
  });

  if (!response.ok) {
    throw new IolRequestError("/token", response.status);
  }

  const body: unknown = await response.json();
  return parseSession(body, requestedAt);
}

function isStillValid(expiresAt: number): boolean {
  return expiresAt - EXPIRY_SAFETY_MARGIN_MILLISECONDS > Date.now();
}
