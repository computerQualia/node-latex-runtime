# Native artifact policy

`node-latex-runtime` does not distribute a native executable. Applications provide Tectonic through an explicit path, the `NODE_LATEX_RUNTIME_TECTONIC_PATH` environment variable, a compatible installed binary package, or `PATH`.

## Distribution model

Native executables may be distributed through separate platform packages. Each platform package owns its executable, supported operating system and architecture, checksum, provenance, license notices, and target-platform tests.

The JavaScript package remains usable without a platform package when the application supplies a compatible Tectonic installation.

## Artifact requirements

A native artifact is eligible for distribution only when its release records include:

- exact upstream Tectonic release and source commit;
- source archive checksum;
- immutable compiler and build-environment versions;
- complete build command;
- artifact SHA-256 and target ABI;
- generated third-party notices for Rust and statically linked native dependencies;
- a successful LaTeX-to-PDF smoke test on the target operating system.

## Release verification

The `Native release gate` workflow accepts a Linux x64 artifact URL and expected SHA-256. It verifies the downloaded bytes, selects the artifact through `NODE_LATEX_RUNTIME_TECTONIC_PATH`, compiles a real document on Ubuntu, and checks the npm package contents.

Every distributed platform artifact requires an equivalent gate on its target operating system. A native artifact must pass its gate before it is referenced by a stable release.

## Repository integrity

`npm run verify:artifacts` requires every `bin/tectonic-*` file to have exactly one entry in `bin/checksums.json` and verifies its SHA-256. The checksum manifest is empty while this package contains no native artifacts.
