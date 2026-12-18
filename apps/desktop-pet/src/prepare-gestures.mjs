import { readFileSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { pathToFileURL } from "node:url";

// JavaScriptCore evaluates a script, not a browser module. The two pure services
// have type-only imports and run in a fresh context for each simulation.
function service(name) {
  const url = import.meta.resolve(`@iol/gesture-purchase/${name}`);
  const source = readFileSync(new URL(url), "utf8");
  return stripTypeScriptTypes(source).replace(/^\s*export /gm, "\n");
}

export function gestureScript() {
  const bridge = readFileSync(new URL("./gestures.js", import.meta.url), "utf8");
  return `"use strict";
${service("gestures")}
${service("purchase")}
${bridge}
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFileSync(process.argv[2], gestureScript());
}
