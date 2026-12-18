import { IolNotFoundError, IolRequestError } from "../errors.js";
import { getAccessToken, invalidateSession } from "./iol-session.js";

const IOL_BASE_URL = "https://api.invertironline.com";

// The IOL credentials can also place orders, so this client deliberately supports GET requests only.
export async function getFromIol(path: string): Promise<unknown> {
  const response = await sendWithSessionRetry(path);

  if (response.status === 404) {
    throw new IolNotFoundError(path);
  }
  if (!response.ok) {
    throw new IolRequestError(path, response.status);
  }

  const body: unknown = await response.json();
  return body;
}

async function sendWithSessionRetry(path: string): Promise<Response> {
  const response = await sendAuthorizedGet(path);
  if (response.status !== 401) {
    return response;
  }

  invalidateSession();
  return sendAuthorizedGet(path);
}

async function sendAuthorizedGet(path: string): Promise<Response> {
  const accessToken = await getAccessToken();
  return fetch(`${IOL_BASE_URL}${path}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}
