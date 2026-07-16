# Milestone 8 - Polish + Offline PWA

- [x] Start `codex/milestone-8` from Milestone 7 checkpoint `c07b656`.
- [x] Audit the existing browser lifecycle, control state, PWA requirements, and accuracy claims.
- [x] Add explicit pause/resume and reset behavior without losing battery-save guarantees.
- [x] Add 1x/2x/4x speed selection and ensure audio is detached/muted above 1x.
- [x] Add classic-green/grayscale palette selection with allocation-free framebuffer rendering.
- [x] Add fullscreen behavior with resilient labels and failure reporting.
- [x] Add a toggleable FPS/emulation-speed overlay with bounded, reset-safe measurements.
- [x] Refine the single-page dark UI across desktop, mobile, focus, disabled, and fullscreen states.
- [x] Add a standards-compliant manifest, install icons, service worker, and versioned offline app-shell cache.
- [x] Ensure service-worker registration/update failures are visible but never block emulation.
- [x] Add focused pure tests for any extracted control/telemetry logic.
- [x] Add a development-only browser smoke for controls, palette, overlay, fullscreen, and offline assets.
- [x] Write `README.md` with honest features, architecture, controls, test results, limitations, and ROM legal note.
- [x] Run full unit/ROM/type/build gates and verify the static production bundle.
- [x] Run browser control/offline/PWA checks and document Lighthouse PWA-category removal.
- [x] Record exact results and remaining manual gates in `PROGRESS.md`.
- [x] Commit the implementation checkpoint and stop for review.

## Review

Implementation and automated verification pass: 897/897 tests, 543/543 ROM
checks, strict typecheck, production build, development control smoke, mobile
width check, and a real production reload after terminating the static server.
The embedded browser refused native fullscreen but the failure path worked.
Chrome removed Lighthouse's PWA category, so installability/offline criteria
were checked directly rather than claiming an obsolete score. Milestones 5-7
still have the explicit user-supplied-game/browser-audio acceptance gaps listed
in `PROGRESS.md`.

## Manual acceptance follow-up - 2026-07-17

- [x] Inspect the live production page after the user's `WORKS` confirmation.
- [x] Confirm continued frame execution and healthy AudioWorklet telemetry.
- [x] Add a repository-root `.gb` ignore guard without hiding test fixtures.
- [x] Record only the gameplay/audio scope actually exercised by the user.
- [x] Commit the acceptance record without staging the user's source edits or ROM.
