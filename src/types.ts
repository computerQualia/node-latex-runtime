export type CompileErrorCode =
  | "ABORTED"
  | "BINARY_NOT_FOUND"
  | "COMPILATION_FAILED"
  | "INVALID_OPTIONS"
  | "OUTPUT_LIMIT"
  | "SPAWN_FAILED"
  | "TIMEOUT";

export type AuxiliaryFile = string | Uint8Array;

export interface CompileOptions {
  /** Name used for the generated PDF. Must be a filename, not a path. */
  outputName?: string;
  /** Maximum compilation time in milliseconds. Default: 60,000. */
  timeout?: number;
  /** Directory for Tectonic's persistent support-file cache. */
  customCacheDir?: string;
  /** Refuse all network access from Tectonic. */
  offline?: boolean;
  /** Compile using Tectonic's restricted mode. Default: true. */
  untrusted?: boolean;
  /** Explicit Tectonic executable, overriding package and PATH discovery. */
  binaryPath?: string;
  /** A pinned local path or URL passed to Tectonic as its support bundle. */
  bundle?: string;
  /** Additional files made available beside the main TeX source. */
  files?: Readonly<Record<string, AuxiliaryFile>>;
  /** Abort the compilation. */
  signal?: AbortSignal;
  /** Maximum captured stdout/stderr per stream. Default: 4 MiB. */
  maxLogBytes?: number;
  /** Maximum accepted PDF size. Default: 32 MiB. */
  maxOutputBytes?: number;
}

export interface CompileErrorDetails {
  code: CompileErrorCode;
  message: string;
  line?: number;
  diagnostic?: string;
  rawStdout?: string;
  rawStderr?: string;
  exitCode?: number | null;
  signal?: NodeJS.Signals | null;
  cause?: unknown;
}
