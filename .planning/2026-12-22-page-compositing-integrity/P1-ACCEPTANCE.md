# P1 Acceptance — Background Surface and Theme Updates

## Objective
Make background color changes update the existing drawing surfaces without unnecessary document navigation, while preserving the proven Electron 45 requirement that a real compositing surface must exist.

## P1-U1: Page Backdrop update contract (test first)
- Repeating the current color is a strict no-op: no `loadURL`, no renderer script, no redundant native color write.
- Changing the color updates the native fallback color and the existing fixed document's CSS.
- A color change must not navigate/recreate the Page Backdrop document.
- Multiple transitions (dark → light → dark) update the same surface and preserve the same WebContents identity.
- Setting the color before the Backdrop exists caches the desired color; attaching the Backdrop later applies that color.
- Synchronous failures are contained and reported through the existing return contract; asynchronous script rejection must not become an unhandled rejection.

## P1-E1: Real Electron theme transition
- Use the existing theme UI or supported theme event path; do not add a test-only production IPC endpoint.
- Capture the exact BFace window using Quartz Window ID snapshots.
- Verify both Chrome base and Page Backdrop surface pixels reach the selected theme colors.
- Verify Page Backdrop WebContents URL / document identity does not change during color-only updates.
- Verify no page fixture pixels appear in Chrome gap or page-card corners during/after the transition.

## P1 acceptance
- P1-U1 all PASS.
- P1-E1 passes light → dark → light on a real Electron 45 window.
- No additional WebContentsView, timer, polling, reload loop, or duplicate theme state is introduced.
- Existing P0 tests remain green.

## Non-goals
- Do not remove Page Backdrop or Chrome base.
- Do not change PANEL_GAP, PANEL_RADIUS, or header geometry.
- Do not redesign theme colors or renderer theme ownership.
