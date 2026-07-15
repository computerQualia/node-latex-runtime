import type { CompileErrorDetails, CompileErrorCode } from "./types.js";

export class CompileError extends Error {
  readonly code: CompileErrorCode;
  readonly line?: number;
  readonly diagnostic?: string;
  readonly rawStdout: string;
  readonly rawStderr: string;
  readonly exitCode?: number | null;
  readonly signal?: NodeJS.Signals | null;

  constructor(details: CompileErrorDetails) {
    super(details.message, details.cause === undefined ? undefined : { cause: details.cause });
    this.name = "CompileError";
    this.code = details.code;
    this.rawStdout = details.rawStdout ?? "";
    this.rawStderr = details.rawStderr ?? "";
    if (details.line !== undefined) this.line = details.line;
    if (details.diagnostic !== undefined) this.diagnostic = details.diagnostic;
    if (details.exitCode !== undefined) this.exitCode = details.exitCode;
    if (details.signal !== undefined) this.signal = details.signal;
  }
}

export function compilationError(
  stdout: string,
  stderr: string,
  exitCode: number | null,
  signal: NodeJS.Signals | null,
): CompileError {
  const combined = `${stderr}\n${stdout}`;
  const classicError = combined.match(/^!\s+(.+)$/m)?.[1];
  const tectonicError = combined.match(/^error:\s*(.+)$/im)?.[1];
  const panicError = combined.match(/thread 'main' panicked at '?([^'\n,]+)'?/i)?.[1];
  const lineText = combined.match(/^l\.(\d+)\b/m)?.[1]
    ?? combined.match(/(?:^|\s)(?:at|on) line (\d+)\b/im)?.[1];
  const diagnostic = classicError ?? tectonicError ?? panicError;
  const fallback = stderr.trim().split("\n").filter(Boolean).slice(-3).join(" | ");

  return new CompileError({
    code: "COMPILATION_FAILED",
    message: diagnostic ?? (fallback || `Tectonic exited unsuccessfully${exitCode === null ? "" : ` (code ${exitCode})`}`),
    ...(lineText === undefined ? {} : { line: Number.parseInt(lineText, 10) }),
    ...(diagnostic === undefined ? {} : { diagnostic }),
    rawStdout: stdout,
    rawStderr: stderr,
    exitCode,
    signal,
  });
}
