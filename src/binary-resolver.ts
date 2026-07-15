import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { access, chmod, copyFile, mkdir, readFile, rename, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { CompileError } from "./errors.js";

const require = createRequire(import.meta.url);
const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const OPTIONAL_PACKAGES: Readonly<Record<string, string>> = {
  "darwin-arm64": "@node-latex-compiler/bin-darwin-arm64",
  "darwin-x64": "@node-latex-compiler/bin-darwin-x64",
  "linux-x64": "@node-latex-compiler/bin-linux-x64",
  "win32-x64": "@node-latex-compiler/bin-win32-x64",
};

async function executable(path: string): Promise<boolean> {
  try {
    await access(path, process.platform === "win32" ? constants.F_OK : constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function resolveOptionalPackage(name: string): Promise<string | undefined> {
  try {
    const manifestPath = require.resolve(`${name}/package.json`);
    const manifest = require(manifestPath) as { bin?: string | Record<string, string> };
    const relative = typeof manifest.bin === "string"
      ? manifest.bin
      : manifest.bin?.tectonic ?? Object.values(manifest.bin ?? {})[0];
    if (!relative) {
      const executableName = process.platform === "win32" ? "tectonic.exe" : "tectonic";
      const conventionalPath = resolve(dirname(manifestPath), "bin", executableName);
      return await executable(conventionalPath) ? conventionalPath : undefined;
    }
    const candidate = resolve(dirname(manifestPath), relative);
    return await executable(candidate) ? candidate : undefined;
  } catch {
    return undefined;
  }
}

async function resolveFromPath(): Promise<string | undefined> {
  const executableName = process.platform === "win32" ? "tectonic.exe" : "tectonic";
  for (const directory of (process.env.PATH ?? "").split(delimiter)) {
    if (!directory) continue;
    const candidate = join(directory, executableName);
    if (await executable(candidate)) return candidate;
  }
  return undefined;
}

export async function resolveBinary(explicitPath?: string): Promise<string> {
  const override = explicitPath ?? process.env.NODE_LATEX_RUNTIME_TECTONIC_PATH;
  if (override) {
    const candidate = resolve(override);
    if (await executable(candidate)) return candidate;
    throw new CompileError({
      code: "BINARY_NOT_FOUND",
      message: `Tectonic executable is not accessible: ${candidate}`,
    });
  }

  const suffix = process.platform === "win32" ? ".exe" : "";
  const bundled = join(packageRoot, "bin", `tectonic-${process.platform}-${process.arch}${suffix}`);
  if (await executable(bundled)) return bundled;

  const optionalPackage = OPTIONAL_PACKAGES[`${process.platform}-${process.arch}`];
  if (optionalPackage) {
    const candidate = await resolveOptionalPackage(optionalPackage);
    if (candidate) return candidate;
  }

  const pathBinary = await resolveFromPath();
  if (pathBinary) return pathBinary;

  throw new CompileError({
    code: "BINARY_NOT_FOUND",
    message: `No Tectonic executable found for ${process.platform}-${process.arch}. Install Tectonic or set NODE_LATEX_RUNTIME_TECTONIC_PATH.`,
  });
}

function isEphemeralRuntime(): boolean {
  return Boolean(
    process.env.AWS_LAMBDA_FUNCTION_NAME
      || process.env.VERCEL
      || process.env.K_SERVICE
      || process.env.FUNCTION_TARGET,
  );
}

/** Copies packaged binaries atomically to executable temporary storage on ephemeral Linux runtimes. */
export async function prepareBinary(source: string): Promise<string> {
  if (process.platform !== "linux" || !isEphemeralRuntime()) return source;

  const hash = createHash("sha256").update(await readFile(source)).digest("hex").slice(0, 16);
  const directory = join(tmpdir(), "node-latex-runtime-bin");
  const destination = join(directory, `tectonic-${basename(source)}-${hash}`);
  await mkdir(directory, { recursive: true });
  if (await executable(destination)) return destination;

  const temporary = `${destination}.${process.pid}.${Date.now()}.tmp`;
  try {
    await copyFile(source, temporary);
    await chmod(temporary, 0o755);
    try {
      await rename(temporary, destination);
    } catch (error) {
      if (!(await executable(destination))) throw error;
    }
  } finally {
    await rm(temporary, { force: true });
  }
  return destination;
}
