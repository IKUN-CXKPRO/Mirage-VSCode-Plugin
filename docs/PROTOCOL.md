# Mirage integration protocol

Source baseline: Mirage d2de589b7f025c328f0be016d44865a01248d44e. Fields below are observed interface facts; no Swift implementation is copied.

## Discovery

`Devices/<UUID>/device.json`: whitelist id, name, profileID, firmwareID. Firmware version is `Firmwares/<firmwareID>/firmware.json.version`. Device identity/binding keys are never sent to the webview or logged by this plugin. Unknown firmware versions show `?`.

`runtime.json`: pid, qemu executable, startedAt, optional endpoints. Endpoint strings are `unix:<absolute path>` or `tcp:<port>`; TCP is always loopback. Do not infer TCP ports. For legacy Unix records only, use system temp `mirage-<lowercase UUID prefix>/vnc.sock` and `qmp-aux.sock`. Verify process executable identity and endpoint arguments when available. Never delete runtime records owned by Mirage.

`Profiles/<id>.json` has screen.width/height/shape/cornerRadius and buttons[].id/title/qcode. Built-ins currently require declarative metadata from the user's Mirage source checkout. Only literal metadata is parsed; Swift is not evaluated. New or unsupported declaration syntax is omitted rather than guessed. Suggested upstream addition: `miragectl profiles --json` returning Codable hardware metadata. No Mirage modifications were required or made.

## RFB / display

RFB 3.8, security type None for local Mirage listeners, ClientInit shared=1. Request 32-bit little-endian true colour, maxima 255, RGB shifts 0/8/16. Support Raw (0), CopyRect (1), DesktopSize (-223), Bell and bounded cut text/colour maps. Alpha is made opaque for Canvas. No clipboard synchronization or arbitrary keyboard forwarding.

A complete `FramebufferUpdate` is the rendering transaction. All rectangles, including self-referential CopyRect, update an offscreen Canvas. Only after the final rectangle is received and applied is the whole buffer copied to visible Canvas in a single operation. DesktopSize similarly commits at that boundary. Network/WS fragmentation must never expose half an update. Screenshot reads the visible, completed frame.

One outstanding update request, incremental after the first/full resize. Delaying the next request implements `maxFps`; do not discard partial incremental updates. Raw message buffering is capped at 32 MiB, framebuffer at 4 million pixels. ws uses no per-message deflate; socket-to-WS forwarding pauses until send callback and WS-to-socket forwarding pauses on backpressure.

Unix touch is RFB PointerEvent (5), left mask 1/0, coordinates in negotiated pixels. Browser scales pointer positions from canvas bounding rect, clamps edges, throttles drag moves to 16 ms, and releases on capture loss/cancel/blur. Wheel is a touch gesture, released after 100 ms idle.

## QMP and lifecycle

Only runtime.endpoints.qmpAux; no primary fallback and no Console connection. Require greeting and `qmp_capabilities`, numeric request IDs, independent event handling, 2.5 s greeting timeout and 4 s command timeout. Lease connections briefly; retain while touch/key is held. Per-device operations are serialized and input queue bounded to 64. Release all held inputs on display detach/dispose.

Profile hardware keys use `input-send-event` with qcode, not guessed device-independent mappings. Windows touch uses absolute axis range 0..32767 and left btn, ordered transitions with 60 ms settling; motion is sent 20 ms before release. Windows behavior is implemented from observed protocol requirements but not tested on Windows hardware.

Start calls `miragectl boot UUID` with environment MIRAGE_LIBRARY and optional MIRAGE_QEMU, after rechecking live state. Stop executes `quit`, then waits for process exit; no force-kill of user VMs. Restart waits for exit before CLI boot so Mirage performs normal storage/log rotation/shell setup. Extension disposal never invokes stop.

## Webview bridge

Extension-side HTTP/WS listener: 127.0.0.1, OS-selected port, random 32-byte token per grant, exact token/path plus Origin from the trusted webview ready message. Reject duplicate browser clients and text frames. Backends are chosen by the host from validated device runtime, never from a browser-provided address. No HTTP content served. CSP: packaged nonce scripts, local stylesheet, loopback WS, no default network/files/CDN. Only package out/ is readable by webview. All commands and screenshots are checked against selected UUID and connection generation.

## Logs

Open file snapshots, incremental bounded reads with streaming UTF-8 decoding and CSI/OSC sanitization. Detect inode/birthtime replacement or size truncation. Discover all *.log, including newly added UARTs. Previous Boot sources are user-selectable. Pause preserves offsets; clear skips to current EOF without truncating files. Original logs remain authoritative.

## References

- [VS Code Webviews](https://code.visualstudio.com/api/extension-guides/webview)
- [VS Code view contributions](https://code.visualstudio.com/api/references/contribution-points#contributes.viewsContainers)
- [QEMU QMP reference](https://www.qemu.org/docs/master/interop/qemu-qmp-ref.html)
