# Roadmap

## Runtime readiness

- Add an integration test against an installed package in a read-only filesystem.
- Measure concurrent compilation behavior and document recommended limits.
- Measure cold and warm Tectonic support-file cache behavior.
- Define the supported Tectonic version range.

## Native distribution

- Establish reproducible builds from pinned Tectonic releases.
- Publish independently versioned packages for supported operating systems and architectures.
- Generate and review third-party notices for every native artifact.
- Add target-platform compilation gates for Linux, macOS, and Windows artifacts.
- Connect successful native gates to the publishing workflow.

## Release readiness

- Add repository, issue tracker, and homepage metadata to `package.json`.
- Verify the package name and publish a prerelease.
- Validate installation and compilation from the published tarball.
- Define compatibility and deprecation policy before `1.0.0`.
