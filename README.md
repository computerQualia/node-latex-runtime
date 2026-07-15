# node-latex-runtime

Compile LaTeX into a PDF `Buffer` from Node.js using [Tectonic](https://tectonic-typesetting.github.io/). `node-latex-runtime` manages compiler discovery, isolated workspaces, support-file caching, bounded subprocesses, cleanup, and structured failures.

The package does not bundle a native executable. Install Tectonic or provide one explicitly. See [NATIVE_ARTIFACTS.md](./NATIVE_ARTIFACTS.md) for the native distribution and verification policy.

## Installation

```sh
npm install node-latex-runtime
```

Install Tectonic for the deployment platform and make sure `tectonic` is on `PATH`, or select an executable explicitly:

```sh
export NODE_LATEX_RUNTIME_TECTONIC_PATH=/absolute/path/to/tectonic
```

The package intentionally does not download or execute a native artifact during installation.

## What it provides

This is not a new TeX engine. Tectonic performs the typesetting. This package provides the Node-facing runtime contract around it:

- source and auxiliary files go into a unique temporary workspace;
- compilation has a deadline, cancellation, and output limits;
- unsafe Tectonic features are restricted by default;
- package caches are redirected to writable storage;
- compiler and infrastructure failures use stable error codes;
- temporary source and output files are removed after every run.

Typical uses include invoices, contracts, résumés, certificates, reports, previews, email attachments, and generated academic documents.

## Requirements

- Node.js 20 or newer
- A supported Tectonic executable available through one of these mechanisms, in order:
  1. `binaryPath`
  2. `NODE_LATEX_RUNTIME_TECTONIC_PATH`
  3. a conventional `bin/tectonic-<platform>-<arch>` file
  4. a compatible `@node-latex-compiler/bin-*` package installed by the application
  5. `tectonic` on `PATH`

This package targets the Node.js runtime. It cannot run in browsers, Edge runtimes, or other environments that cannot launch native processes.

### Platform support

| Platform | Tectonic discovery |
| --- | --- |
| Linux x64 | explicit path, compatible installed binary package, or `PATH` |
| Linux arm64 | explicit path or `PATH` |
| macOS arm64/x64 | explicit path, compatible installed binary package, or `PATH` |
| Windows x64 | explicit path, compatible installed binary package, or `PATH` |

No platform receives a native executable from `node-latex-runtime` during installation.

## Usage

```ts
import { compile } from "node-latex-runtime";

const pdf = await compile(String.raw`
  \documentclass{article}
  \begin{document}
  Hello from Tectonic.
  \end{document}
`, {
  timeout: 30_000,
  outputName: "hello.pdf",
});
```

Additional source files can be supplied without writing a persistent workspace:

```ts
const pdf = await compile(source, {
  files: {
    "images/logo.png": logoBuffer,
    "references.bib": bibliography,
  },
});
```

To compile a source file:

```ts
import { compileFile } from "node-latex-runtime";

const pdf = await compileFile("./document.tex");
```

`compileFile` reads only the primary file. Pass referenced images, classes, fonts, and bibliography files through `files`.

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `outputName` | `document.pdf` | Safe filename used for the temporary source and output |
| `timeout` | `60000` | Subprocess deadline in milliseconds |
| `customCacheDir` | OS temp directory | Persistent Tectonic support-file cache |
| `offline` | `false` | Pass `--only-cached` and refuse support-file downloads |
| `untrusted` | `true` | Pass `--untrusted` and set `TECTONIC_UNTRUSTED_MODE` |
| `binaryPath` | auto-detected | Explicit Tectonic executable |
| `bundle` | Tectonic default | Pinned bundle path or URL passed with `--bundle` |
| `files` | `{}` | Relative auxiliary paths mapped to strings or bytes |
| `signal` | none | `AbortSignal` used to cancel compilation |
| `maxLogBytes` | 4 MiB | Per-stream stdout/stderr capture limit |
| `maxOutputBytes` | 32 MiB | Maximum returned PDF size |

On a cold start, `offline: true` succeeds only if the configured cache already contains every required support file or `bundle` points to a complete local bundle.

## Errors

Failures reject with `CompileError`, which has a stable `code`:

- `ABORTED`
- `BINARY_NOT_FOUND`
- `COMPILATION_FAILED`
- `INVALID_OPTIONS`
- `OUTPUT_LIMIT`
- `SPAWN_FAILED`
- `TIMEOUT`

Compiler failures may also include `line`, `diagnostic`, `rawStdout`, `rawStderr`, `exitCode`, and `signal`.

## Read-only and ephemeral deployments

Package a verified Tectonic binary built for the exact deployment OS and architecture. `NODE_LATEX_RUNTIME_TECTONIC_PATH` can select a deployed executable explicitly. On recognized ephemeral Linux runtimes, the wrapper atomically copies packaged binaries into `/tmp`, marks them executable, and reuses the content-addressed copy on later invocations.

The cache lives under `/tmp` by default and therefore survives some warm invocations, but it is not durable. Use a local pinned bundle when compilation must not depend on network access.

Do not expose compilation as an unlimited public endpoint. Keep request limits in front of this package and choose `timeout`, `maxLogBytes`, and `maxOutputBytes` appropriate to the host's memory and execution limits. Tectonic's untrusted mode reduces risk, but it is not a replacement for OS/container isolation when compiling hostile input.

## Development

```sh
npm install
npm test
```

The deterministic test suite uses a fake Tectonic executable and does not download TeX support files. Native release candidates are checked separately by the target-platform release gate described in [NATIVE_ARTIFACTS.md](./NATIVE_ARTIFACTS.md).

See [DESIGN.md](./DESIGN.md) for the runtime architecture and [ROADMAP.md](./ROADMAP.md) for planned work.
