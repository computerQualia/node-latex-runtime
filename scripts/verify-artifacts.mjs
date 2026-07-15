import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { access, readFile, readdir, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const binDirectory = join(root, "bin");
const manifest = JSON.parse(await readFile(join(binDirectory, "checksums.json"), "utf8"));
const nativeFiles = (await readdir(binDirectory)).filter((name) => name.startsWith("tectonic-"));

assert.deepEqual(
  nativeFiles.sort(),
  Object.keys(manifest).sort(),
  "every native artifact must have exactly one checksums.json entry",
);

for (const [name, metadata] of Object.entries(manifest)) {
  const path = join(binDirectory, name);
  await access(path);
  const contents = await readFile(path);
  const digest = createHash("sha256").update(contents).digest("hex");
  assert.equal(digest, metadata.sha256, `${name} does not match its pinned SHA-256 checksum`);
  assert.ok((await stat(path)).size > 0, `${name} is empty`);
}

console.log(`Verified ${Object.keys(manifest).length} native artifact(s).`);
