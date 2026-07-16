# Milestone 1 — Scaffold + Cartridge

- [x] Confirm the workspace is empty and review prior lessons.
- [x] Initialize an isolated Git repository on `codex/milestone-1`.
- [x] Install and lock Vite, TypeScript, and Vitest as the only dependencies.
- [x] Configure strict, DOM-free core typechecking plus web and test projects.
- [x] Implement typed cartridge-header parsing and ROM-only mapping.
- [x] Implement `.gb` file input and drag/drop header inspection.
- [x] Add comprehensive hand-built fake-ROM unit tests.
- [x] Run unit tests, typechecking, production build, and browser smoke checks.
- [x] Record exact results in `PROGRESS.md`.
- [x] Review the diff and commit the completed milestone.

## Review

Implementation is limited to Milestone 1. The core has no DOM types or browser
imports, cartridge data is copied before mapping, unsupported hardware is rejected
explicitly, and no ROM binaries are present in the repository.

Final verification passed: 81 unit tests, all strict TypeScript projects, the Vite
production build, file-input handling, drag/drop handling, and a clean browser
console. The remaining step is the milestone commit.
