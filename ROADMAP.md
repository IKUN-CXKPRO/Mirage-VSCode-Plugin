# Delivery plan

- P0: source research, architecture, repository, build/debug tooling.
- P1: library resolution, profiles, UUID discovery, validated runtime snapshots, movable sidebar.
- P2: authenticated VNC bridge, independent RFB Canvas, input, scaling, reconnect, hidden-view teardown.
- P3: bounded incremental UTF-8 logs, native channels, source/history selection, pause/clear/open.
- P4: CLI boot, auxiliary QMP stop/key/touch, restart, PNG screenshot, palette commands.
- P5: localization, tests, actual VM and extension-host verification, docs, CI, installable VSIX.

Acceptance evidence and remaining limitations are maintained in docs/VALIDATION.md. Completion means evidence, not merely an implemented checkbox.

## Current delivery: 0.1.1

P0–P4 core implementation and macOS real-device integration are in place. P5 includes bilingual UI, CI definition, package/install validation and regression tests. Cross-platform/editor execution, native sidebar placement observation, high-FPS visual retest on the user's exact page, and long-running performance acceptance remain open; see docs/VALIDATION.md. The 0.1.1 renderer addresses the reported partial-update tearing with atomic framebuffer presentation.

## AstroBox 0.2.0

Local API v2 authentication, local file selection/upload, explicit AstroBox target selection, queue submission and progress are implemented. Real authentication, device/queue queries and upload/delete are verified; real installation awaits a connected device and user-selected resource. No changes to Mirage or AstroBox source and no additional runtime dependencies.
