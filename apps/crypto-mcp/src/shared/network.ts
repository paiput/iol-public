import { BlockList } from "node:net";
import { networkInterfaces } from "node:os";

const tailnet = new BlockList();
tailnet.addSubnet("100.64.0.0", 10);

export function isTailnetIp(address: string) {
  return tailnet.check(address);
}

export function tailnetAddress() {
  return networkInterfaces().tailscale0?.find(
    ({ family, address }) => family === "IPv4" && isTailnetIp(address),
  )?.address;
}
