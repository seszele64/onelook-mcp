import { chmodSync, readFileSync } from "node:fs";

const target = new URL("../dist/index.js", import.meta.url);
const firstLine = readFileSync(target, "utf8").split("\n", 1)[0];
if (!firstLine.startsWith("#!/usr/bin/env node")) {
  console.error("dist/index.js is missing its node shebang.");
  process.exit(1);
}
chmodSync(target, 0o755);
console.log("dist/index.js has a shebang and is executable.");
