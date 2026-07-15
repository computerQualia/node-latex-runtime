import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { access, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, normalize, parse, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
import { compilationError, CompileError } from "./errors.js";
import { prepareBinary, resolveBinary } from "./binary-resolver.js";
import type { AuxiliaryFile, CompileOptions } from "./types.js";

const DEFAULT_TIMEOUT = 60_000;
const DEFAULT_MAX_LOG_BYTES = 4 * 1024 * 1024;
const DEFAULT_MAX_OUTPUT_BYTES = 32 * 1024 * 1024;

interface NormalizedOptions {
  outputName: string;
  timeout: number;
  cacheDir: string;
  offline: boolean;
  untrusted: boolean;
  binaryPath?: string;
  bundle?: string;
  files: Readonly<Record<string, AuxiliaryFile>>;
  signal?: AbortSignal;
  maxLogBytes: number;
  maxOutputBytes: number;
}

interface ProcessResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
}

function positiveInteger(value: number | undefined, fallback: number, name: string): number {
  const result = value ?? fallback;
  if (!Number.isSafeInteger(result) || result <= 0) {
    throw new CompileError({ code: "INVALID_OPTIONS", message: `${name} must be a positive integer` });
  }
  return result;
}

function normalizeOptions(options: CompileOptions): NormalizedOptions {
  const outputName = options.outputName ?? "document.pdf";
  if (
    basename(outputName) !== outputName
    || outputName === "."
    || outputName === ".."
    || !outputName.endsWith(".pdf")
    || /[\0/\\<>:"|?*]/u.test(outputName)
    || /[. ]\.pdf$/u.test(outputName)
  ) {
    throw new CompileError({
      code: "INVALID_OPTIONS",
      message: "outputName must be a plain filename ending in .pdf",
    });
  }

  const cacheDir = resolve(options.customCacheDir ?? join(tmpdir(), "node-latex-runtime-cache"));
  return {
    outputName,
    timeout: positiveInteger(options.timeout, DEFAULT_TIMEOUT, "timeout"),
    cacheDir,
    offline: options.offline ?? false,
    untrusted: options.untrusted ?? true,
    ...(options.binaryPath === undefined ? {} : { binaryPath: options.binaryPath }),
    ...(options.bundle === undefined ? {} : { bundle: options.bundle }),
    files: options.files ?? {},
    ...(options.signal === undefined ? {} : { signal: options.signal }),
    maxLogBytes: positiveInteger(options.maxLogBytes, DEFAULT_MAX_LOG_BYTES, "maxLogBytes"),
    maxOutputBytes: positiveInteger(options.maxOutputBytes, DEFAULT_MAX_OUTPUT_BYTES, "maxOutputBytes"),
  };
}

function safeAuxiliaryPath(root: string, relativePath: string): string {
  if (
    !relativePath
    || isAbsolute(relativePath)
    || relativePath.includes("\\")
    || relativePath.includes("\0")
    || normalize(relativePath).split(sep).includes("..")
  ) {
    throw new CompileError({
      code: "INVALID_OPTIONS",
      message: `Invalid auxiliary file path: ${JSON.stringify(relativePath)}`,
    });
  }
  const destination = resolve(root, relativePath);
  if (destination !== root && !destination.startsWith(`${root}${sep}`)) {
    throw new CompileError({ code: "INVALID_OPTIONS", message: `Auxiliary file escapes workspace: ${relativePath}` });
  }
  return destination;
}

async function writeAuxiliaryFiles(root: string, files: Readonly<Record<string, AuxiliaryFile>>, inputName: string): Promise<void> {
  for (const [relativePath, contents] of Object.entries(files)) {
    const destination = safeAuxiliaryPath(root, relativePath);
    if (destination === join(root, inputName)) {
      throw new CompileError({ code: "INVALID_OPTIONS", message: `${inputName} is reserved for the primary source` });
    }
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, contents);
  }
}

function terminate(pid: number | undefined, signal: NodeJS.Signals): void {
  if (pid === undefined) return;
  try {
    if (process.platform === "win32") process.kill(pid, signal);
    else process.kill(-pid, signal);
  } catch {
    // The process may have exited between the close event and cleanup.
  }
}

function runTectonic(
  binary: string,
  args: readonly string[],
  cwd: string,
  options: NormalizedOptions,
): Promise<ProcessResult> {
  return new Promise((resolvePromise, reject) => {
    if (options.signal?.aborted) {
      reject(new CompileError({ code: "ABORTED", message: "LaTeX compilation was aborted", cause: options.signal.reason }));
      return;
    }

    const child = spawn(binary, args, {
      cwd,
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      env: {
        ...process.env,
        HOME: tmpdir(),
        XDG_CACHE_HOME: join(tmpdir(), "node-latex-runtime-xdg-cache"),
        TECTONIC_CACHE_DIR: options.cacheDir,
        ...(options.untrusted ? { TECTONIC_UNTRUSTED_MODE: "1" } : {}),
      },
    });

    let stdout: Buffer = Buffer.alloc(0);
    let stderr: Buffer = Buffer.alloc(0);
    let settled = false;
    let termination: "abort" | "log" | "timeout" | undefined;

    const finishError = (error: CompileError): void => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const kill = (reason: typeof termination): void => {
      if (termination) return;
      termination = reason;
      terminate(child.pid, "SIGTERM");
      killTimer = setTimeout(() => terminate(child.pid, "SIGKILL"), 500);
      killTimer.unref();
    };
    const append = (current: Buffer, chunk: Buffer): Buffer => {
      if (current.length + chunk.length > options.maxLogBytes) {
        kill("log");
        return Buffer.concat([current, chunk.subarray(0, Math.max(0, options.maxLogBytes - current.length))]);
      }
      return Buffer.concat([current, chunk]);
    };
    const abort = (): void => kill("abort");
    const cleanup = (): void => {
      clearTimeout(timeoutTimer);
      if (killTimer) clearTimeout(killTimer);
      options.signal?.removeEventListener("abort", abort);
    };

    const timeoutTimer = setTimeout(() => kill("timeout"), options.timeout);
    timeoutTimer.unref();
    let killTimer: NodeJS.Timeout | undefined;
    options.signal?.addEventListener("abort", abort, { once: true });
    child.stdout.on("data", (chunk: Buffer) => { stdout = append(stdout, chunk); });
    child.stderr.on("data", (chunk: Buffer) => { stderr = append(stderr, chunk); });

    child.once("error", (cause) => {
      finishError(new CompileError({ code: "SPAWN_FAILED", message: `Could not start Tectonic: ${cause.message}`, cause }));
    });
    child.once("close", (exitCode, signal) => {
      if (settled) return;
      settled = true;
      cleanup();
      const rawStdout = stdout.toString("utf8");
      const rawStderr = stderr.toString("utf8");
      if (termination === "timeout") {
        reject(new CompileError({ code: "TIMEOUT", message: `LaTeX compilation exceeded ${options.timeout}ms`, rawStdout, rawStderr, exitCode, signal }));
      } else if (termination === "abort") {
        reject(new CompileError({ code: "ABORTED", message: "LaTeX compilation was aborted", rawStdout, rawStderr, exitCode, signal, cause: options.signal?.reason }));
      } else if (termination === "log") {
        reject(new CompileError({ code: "OUTPUT_LIMIT", message: `Tectonic log exceeded ${options.maxLogBytes} bytes`, rawStdout, rawStderr, exitCode, signal }));
      } else {
        resolvePromise({ stdout: rawStdout, stderr: rawStderr, exitCode, signal });
      }
    });
  });
}

export async function compile(source: string | Uint8Array, options: CompileOptions = {}): Promise<Buffer> {
  if (typeof source !== "string" && !(source instanceof Uint8Array)) {
    throw new TypeError("source must be a string or Uint8Array");
  }
  const normalized = normalizeOptions(options);
  const workDir = await mkdtemp(join(tmpdir(), "node-latex-runtime-job-"));
  const stem = parse(normalized.outputName).name;
  const inputName = `${stem}.tex`;
  const outputPath = join(workDir, normalized.outputName);

  try {
    await mkdir(normalized.cacheDir, { recursive: true });
    await mkdir(join(tmpdir(), "node-latex-runtime-xdg-cache"), { recursive: true });
    await writeAuxiliaryFiles(workDir, normalized.files, inputName);
    await writeFile(join(workDir, inputName), source);

    const binary = await prepareBinary(await resolveBinary(normalized.binaryPath));
    const args = [
      inputName,
      "--outdir", workDir,
      "--color", "never",
      "--chatter", "minimal",
      "--keep-logs",
      ...(normalized.offline ? ["--only-cached"] : []),
      ...(normalized.untrusted ? ["--untrusted"] : []),
      ...(normalized.bundle ? ["--bundle", normalized.bundle] : []),
    ];
    const result = await runTectonic(binary, args, workDir, normalized);
    if (result.exitCode !== 0) {
      throw compilationError(result.stdout, result.stderr, result.exitCode, result.signal);
    }

    try {
      await access(outputPath, constants.R_OK);
    } catch (cause) {
      throw new CompileError({
        code: "COMPILATION_FAILED",
        message: "Tectonic exited successfully but did not create the expected PDF",
        rawStdout: result.stdout,
        rawStderr: result.stderr,
        exitCode: result.exitCode,
        signal: result.signal,
        cause,
      });
    }
    const outputStat = await stat(outputPath);
    if (outputStat.size > normalized.maxOutputBytes) {
      throw new CompileError({
        code: "OUTPUT_LIMIT",
        message: `Generated PDF exceeds ${normalized.maxOutputBytes} bytes`,
      });
    }
    return await readFile(outputPath);
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

export async function compileFile(inputPath: string, options: CompileOptions = {}): Promise<Buffer> {
  const source = await readFile(inputPath);
  return compile(source, options);
}
