# Design: node-latex-runtime

## Purpose

This package turns Tectonic into a bounded Node.js operation:

```text
LaTeX source + auxiliary files -> PDF Buffer or structured CompileError
```

It is intended for applications that generate invoices, reports, contracts, résumés, certificates, previews, and other PDF documents. It is not a new TeX engine, browser renderer, hosted compilation service, or complete replacement for TeX Live.

## Responsibilities

The runtime owns the process and filesystem concerns around Tectonic:

- unique job workspaces under the OS temporary directory;
- explicit support-file cache placement;
- native executable discovery and content-addressed Linux extraction;
- deadlines, cancellation, process-group termination, and bounded logs;
- restricted Tectonic mode by default;
- validated auxiliary paths and output names;
- bounded PDF output;
- cleanup on success, failure, timeout, and cancellation;
- stable error codes with raw diagnostics.

## Public API

```ts
compile(source: string | Uint8Array, options?: CompileOptions): Promise<Buffer>
compileFile(inputPath: string, options?: CompileOptions): Promise<Buffer>
resolveBinary(explicitPath?: string): Promise<string>
```

The complete option and error types are defined in `src/types.ts` and documented in `README.md`.

## Binary resolution

Resolution order:

1. `binaryPath` option
2. `NODE_LATEX_RUNTIME_TECTONIC_PATH`
3. conventional `bin/tectonic-<platform>-<arch>` artifact, if a downstream package adds one
4. compatible, separately installed `@node-latex-compiler/bin-*` package
5. `tectonic` on `PATH`

No native executable is bundled. The artifact policy is documented in `NATIVE_ARTIFACTS.md`.

Packaged binaries are copied into executable temporary storage only on recognized ephemeral Linux hosts. The destination name includes the binary's SHA-256 digest, and the copy is published by atomic rename.

## Compilation lifecycle

1. Validate options before launching a process.
2. Create a unique workspace.
3. Write validated auxiliary files and the primary source.
4. Resolve and prepare Tectonic.
5. Launch Tectonic in its own process group with redirected cache variables.
6. Apply `--untrusted`, `--only-cached`, and bundle options as requested.
7. Bound execution time and captured output.
8. Validate and read the expected PDF.
9. Remove the job workspace in `finally`.

The support-file cache is intentionally outside the job workspace so it can be reused. Source files and generated PDFs are never stored in that cache.

## Security boundary

Tectonic's untrusted mode is enabled by default, but it is defense in depth rather than a complete sandbox. Applications compiling hostile documents should also use request limits and OS/container isolation.

The package rejects absolute or parent-traversing auxiliary paths and output names containing directory components. Child stdout, stderr, execution time, and returned PDF size are bounded.

## Verification

The deterministic suite uses a fake executable to cover:

- successful compilation and auxiliary files;
- offline, bundle, and restricted flags;
- parsed LaTeX errors and native panics;
- timeout and abort behavior;
- log limits and missing output;
- output and auxiliary path traversal;
- explicit binary failures;
- job/cache separation.

CI runs those tests and strict typechecking on Node 20, 22, and 24 across Linux, macOS, and Windows. Native release candidates are verified by a separate target-platform release gate.
