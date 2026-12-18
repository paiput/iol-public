import { BlockList } from "node:net";
import { open } from "node:fs/promises";
import { parseEnv } from "node:util";
import { z } from "zod";

const allowedServers = new BlockList();
allowedServers.addAddress("127.0.0.1");
allowedServers.addSubnet("100.64.0.0", 10);

export async function readConnection(path: string) {
  const file = await open(path, "r");
  try {
    const info = await file.stat();
    if (!info.isFile() || (info.mode & 0o077) !== 0 || info.size > 16_384) {
      throw new Error("Invalid private key file");
    }
    const { IOL_MCP_HTTP_KEY, IOL_MCP_HTTP_URL = "http://127.0.0.1:8787/mcp" } = parseEnv(
      await file.readFile("utf8"),
    );
    const url = new URL(IOL_MCP_HTTP_URL);
    if (
      !allowedServers.check(url.hostname) ||
      !url.port ||
      IOL_MCP_HTTP_URL !== "http://" + url.host + "/mcp"
    ) {
      throw new Error("Expected a loopback or tailnet MCP endpoint");
    }
    const key = z
      .string()
      .regex(/^[A-Za-z0-9_-]{32,128}$/)
      .parse(IOL_MCP_HTTP_KEY);
    return { key, url };
  } finally {
    await file.close();
  }
}
