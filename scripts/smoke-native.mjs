import assert from "node:assert/strict";
import { compile, resolveBinary } from "../dist/index.js";

const binary = await resolveBinary();
console.log(`Using Tectonic executable: ${binary}`);

const pdf = await compile(String.raw`\documentclass{article}
\begin{document}
Native compilation smoke test.
\end{document}`, {
  outputName: "smoke.pdf",
  timeout: 120_000,
  maxOutputBytes: 8 * 1024 * 1024,
});

assert.equal(pdf.subarray(0, 4).toString("ascii"), "%PDF", "Tectonic did not produce a PDF");
assert.ok(pdf.length > 100, "Generated PDF is unexpectedly small");
console.log(`Native smoke test generated ${pdf.length} bytes.`);
