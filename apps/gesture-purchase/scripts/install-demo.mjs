#!/usr/bin/env node
import { cp } from "node:fs/promises";
import { basename, resolve } from "node:path";

const destination = resolve(process.argv[2] ?? "public", "iol-gestures");
await cp(new URL("../dist/", import.meta.url), destination, {
  recursive: true,
  filter: (source) => basename(source) !== "types",
});
console.log(`Gesture simulator installed in ${destination}. Open /iol-gestures/index.html on your dev server.`);
