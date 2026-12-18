import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isRecord } from "../../../shared/json.js";

const directory = join(import.meta.dirname, "../../../../.news-cache");

function redisCredentials() {
  const url = process.env.KV_REST_API_URL;
  const token = process.env.KV_REST_API_TOKEN;
  return url && token ? { url, token } : null;
}

async function runRedis(credentials: { url: string; token: string }, command: string[]) {
  const response = await fetch(credentials.url, {
    method: "POST",
    headers: { Authorization: `Bearer ${credentials.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(command),
    signal: AbortSignal.timeout(1500),
  });
  if (!response.ok) throw new Error(`News storage returned ${response.status}`);
  const data: unknown = await response.json();
  if (!isRecord(data) || data.error) throw new Error("Invalid news storage response");
  return data.result;
}

export async function readNewsValue(key: string): Promise<unknown> {
  try {
    const redis = redisCredentials();
    if (!redis && process.env.VERCEL) return null;
    const data = redis
      ? await runRedis(redis, ["GET", `iol:news:v1:${key}`])
      : await readFile(join(directory, `${key}.json`), "utf8");
    return typeof data === "string" ? JSON.parse(data) : null;
  } catch (error) {
    if (!isRecord(error) || error.code !== "ENOENT") console.warn("Could not read news cache");
    return null;
  }
}

export async function writeNewsValue(key: string, value: unknown, ttl: number): Promise<void> {
  try {
    const redis = redisCredentials();
    const data = JSON.stringify(value);
    if (redis) {
      await runRedis(redis, ["SET", `iol:news:v1:${key}`, data, "EX", String(Math.ceil(ttl / 1000))]);
    } else if (!process.env.VERCEL) {
      await mkdir(directory, { recursive: true });
      const temporary = join(directory, `${key}-${randomUUID()}.tmp`);
      await writeFile(temporary, data);
      await rename(temporary, join(directory, `${key}.json`));
    }
  } catch {
    console.warn("Could not persist news cache");
  }
}
