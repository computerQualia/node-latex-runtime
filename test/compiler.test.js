import assert from "node:assert/strict";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import process from "node:process";
import test, { after } from "node:test";
import { compile, compileFile, CompileError, resolveBinary } from "../dist/index.js";

const fixtureDir = await mkdtemp(join(tmpdir(), "node-latex-runtime-test-"));
const fakeTectonic = process.execPath;

function fakeDocument(mode, output = mode) {
  return String.raw`
const fs = require("node:fs");
const path = require("node:path");
const args = process.argv.slice(2);
const input = path.basename(process.argv[1]);
const outdirIndex = args.indexOf("--outdir");
const outdir = args[outdirIndex + 1];
const mode = ${JSON.stringify(mode)};
if (mode === "SLEEP") setTimeout(() => {}, 10_000);
else if (mode === "FAIL") {
  process.stderr.write("! Undefined control sequence.\nl.7 \\badcommand\n");
  process.exitCode = 1;
} else if (mode === "PANIC") {
  process.stderr.write("thread 'main' panicked at /build/tectonic/src/main.rs:42:5:\nevent loop thread panicked\n");
  process.exitCode = 101;
} else if (mode === "NO_OUTPUT") {
  process.exitCode = 0;
} else if (mode === "LOUD") {
  process.stderr.write("x".repeat(64 * 1024));
  setTimeout(() => {}, 10_000);
} else {
  if (mode === "CHECK_FLAGS") {
    if (!args.includes("--only-cached") || !args.includes("--untrusted") || !args.includes("--bundle")) process.exit(9);
    if (!fs.existsSync(path.join(process.cwd(), "assets", "data.txt"))) process.exit(10);
  }
  const stem = path.parse(input).name;
  fs.writeFileSync(path.join(outdir, stem + ".pdf"), "%PDF-1.7\n" + ${JSON.stringify(output)});
}
`;
}

after(async () => {
  await rm(fixtureDir, { recursive: true, force: true });
});

test("compiles source and passes secure/cache/bundle options", async () => {
  const pdf = await compile(fakeDocument("CHECK_FLAGS"), {
    binaryPath: fakeTectonic,
    outputName: "report.pdf",
    offline: true,
    bundle: "https://example.invalid/bundle.ttb",
    files: { "assets/data.txt": "hello" },
  });
  assert.match(pdf.toString(), /^%PDF-1\.7\nCHECK_FLAGS$/);
});

test("compileFile reads the primary source", async () => {
  const input = join(fixtureDir, "input.tex");
  await writeFile(input, fakeDocument("SUCCESS", "from file"));
  const pdf = await compileFile(input, { binaryPath: fakeTectonic });
  assert.match(pdf.toString(), /from file/);
});

test("returns a structured diagnostic for compiler failures", async () => {
  await assert.rejects(
    compile(fakeDocument("FAIL"), { binaryPath: fakeTectonic }),
    (error) => {
      assert.ok(error instanceof CompileError);
      assert.equal(error.code, "COMPILATION_FAILED");
      assert.equal(error.line, 7);
      assert.equal(error.diagnostic, "Undefined control sequence.");
      assert.match(error.rawStderr, /badcommand/);
      return true;
    },
  );
});

test("preserves a useful diagnostic for native compiler panics", async () => {
  await assert.rejects(
    compile(fakeDocument("PANIC"), { binaryPath: fakeTectonic }),
    (error) => {
      assert.ok(error instanceof CompileError);
      assert.equal(error.code, "COMPILATION_FAILED");
      assert.match(error.message, /main\.rs:42:5/);
      assert.equal(error.exitCode, 101);
      return true;
    },
  );
});

test("terminates compilation at the timeout", async () => {
  await assert.rejects(
    compile(fakeDocument("SLEEP"), { binaryPath: fakeTectonic, timeout: 50 }),
    (error) => error instanceof CompileError && error.code === "TIMEOUT",
  );
});

test("supports AbortSignal", async () => {
  const controller = new AbortController();
  setTimeout(() => controller.abort("cancelled"), 25);
  await assert.rejects(
    compile(fakeDocument("SLEEP"), { binaryPath: fakeTectonic, signal: controller.signal }),
    (error) => error instanceof CompileError && error.code === "ABORTED",
  );
});

test("limits captured compiler output", async () => {
  await assert.rejects(
    compile(fakeDocument("LOUD"), { binaryPath: fakeTectonic, maxLogBytes: 1024 }),
    (error) => error instanceof CompileError && error.code === "OUTPUT_LIMIT",
  );
});

test("rejects path traversal before compilation", async () => {
  await assert.rejects(
    compile("hello", { binaryPath: fakeTectonic, files: { "../secret": "no" } }),
    (error) => error instanceof CompileError && error.code === "INVALID_OPTIONS",
  );
  await assert.rejects(
    compile("hello", { binaryPath: fakeTectonic, outputName: "../report.pdf" }),
    (error) => error instanceof CompileError && error.code === "INVALID_OPTIONS",
  );
  await assert.rejects(
    compile("hello", { binaryPath: fakeTectonic, outputName: "report.PDF" }),
    (error) => error instanceof CompileError && error.code === "INVALID_OPTIONS",
  );
});

test("rejects a successful process that produces no PDF", async () => {
  await assert.rejects(
    compile(fakeDocument("NO_OUTPUT"), { binaryPath: fakeTectonic }),
    (error) => error instanceof CompileError && error.code === "COMPILATION_FAILED",
  );
});

test("reports an inaccessible explicit binary", async () => {
  await assert.rejects(
    compile("hello", { binaryPath: join(fixtureDir, "missing") }),
    (error) => error instanceof CompileError && error.code === "BINARY_NOT_FOUND",
  );
});

test("resolves the canonical Tectonic environment variable", async () => {
  const previous = process.env.NODE_LATEX_RUNTIME_TECTONIC_PATH;
  process.env.NODE_LATEX_RUNTIME_TECTONIC_PATH = fakeTectonic;
  try {
    assert.equal(await resolveBinary(), fakeTectonic);
  } finally {
    if (previous === undefined) delete process.env.NODE_LATEX_RUNTIME_TECTONIC_PATH;
    else process.env.NODE_LATEX_RUNTIME_TECTONIC_PATH = previous;
  }
});

test("does not leave the source in its cache directory", async () => {
  const cacheDir = join(fixtureDir, "cache");
  await compile(fakeDocument("SUCCESS", "private source"), { binaryPath: fakeTectonic, customCacheDir: cacheDir });
  assert.deepEqual(await readdir(cacheDir), []);
});
