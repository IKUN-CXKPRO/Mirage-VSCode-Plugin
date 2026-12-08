# Architecture / 源码研究

Research baseline: local Mirage d2de589b7f025c328f0be016d44865a01248d44e, 2026-12-08. No Mirage changes.

Reviewed library/models, Runtime (DeviceSession, LaunchPlan, VNCClient, QMPClient, Socket, ConsoleConnection, HostProcess), miragectl, native/cross-platform screen, console and app lifecycle. Other subsystems (firmware import/storage, archive, companion) are outside extension control; extension delegates provisioning and boot to Mirage.

Library precedence: extension setting → MIRAGE_LIBRARY → miragectl library → macOS UserDefaults suite moe.astralsight.mirage / LibraryPath → platform Application Support default. Device JSON refers to firmwareID/profileID; never forward binding/identity secrets to webview. Runtime contains pid, qemu, startedAt, commandLine and endpoints strings unix:PATH / tcp:PORT. Check process identity, not merely existence. Older Unix records derive paths from OS temp directory and lowercase UUID prefix.

LaunchPlan uses VNC share=force-shared, primary QMP, qmpAux, Console, GDB. Console has a single consumer; QEMU itself writes console.log so extension only tails files. UART files are discovered dynamically. Logs rotate into Previous Boot. QMP auxiliary has one consumer: use short leases, serialize operations, fail visibly on occupied monitor, never fall back to primary. VNC uses shared ClientInit, RFB 3.8, raw rectangles and DesktopSize. One outstanding incremental framebuffer request bounds buffering. Browser Canvas handles rectangles directly over binary WebSocket; no full-frame PNG/base64 loop. This smaller independently implemented subset replaces noVNC: QEMU here requires no authentication or advanced encodings. ws is the sole runtime dependency.

Windows DeviceSession.touch uses ordered QMP absolute axes (0..32767) + left button, 60 ms transition sampling and release motion 20 ms before up; Unix uses RFB pointer pixels. Input is generation-bound and released on cancellation/switch/hide. Hardware keys come only from Profile. CLI boot reuses Mirage's storage and shell injection; stop uses auxiliary quit; restart performs shutdown then boot, not system_reset.

DeviceManager keeps UUID sessions independently; selection only changes display attachment. Logs remain per device/source. Polling async snapshots (1 s devices, 200 ms logs) handles atomic writes, deleted/recreated files and platform differences without recursive watcher dependencies. Reads are bounded, UTF-8/ANSI state survives chunk boundaries.

Profile limitation: miragectl profiles is human-readable and lacks JSON/buttons/shape. Custom Profiles/*.json is authoritative. For built-ins, read declarative metadata from an installed Mirage source checkout (auto-detected on macOS via MirageSourceRoot in app Info.plist, or mirage.sourcePath). No built-in model table or AGPL implementation is copied. If unavailable, the framebuffer still works using negotiated dimensions, but shape/buttons are unknown and visibly reported. A future upstream read-only JSON metadata command is preferable; see docs/PROTOCOL.md.

The bridge binds 127.0.0.1:0 with 256-bit session tokens, exact origin and path validation, one browser connection per grant, bounded queues, and only a server-owned VNC endpoint. CSP disallows inline code/CDN. localResourceRoots includes only packaged media. Paths/executables are machine-scoped settings to prevent workspace command injection. No process control shell interpolation.

VS Code stable views API cannot guarantee initial secondary-sidebar placement. User moves the container via native Move View controls; layout persists in editor. extensionKind ui keeps Mirage connections local during remote editing. Browser-only editors are unsupported.

## AstroBox (0.2.0)

AstroBoxIntegration adds native file selection, explicit AstroBox target selection and install progress without changing the VM session layer. AstroBoxClient independently speaks Local API v2 over a configurable loopback origin. Use SecretStorage for origin-scoped Ed25519 identity; sessions are memory-only. Upload a file-backed Blob, then queue with a captured AstroBox deviceId, and observe only the returned task. AstroBox IDs are separate from Mirage UUIDs; never infer targets from display names or retarget after selection changes. API requests and credentials stay in the extension host, not the webview. Disposal aborts local requests, never cancels server tasks or VMs. See docs/ASTROBOX.md for scopes, endpoints and verified limits.
