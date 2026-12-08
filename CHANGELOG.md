# Changelog

## 0.2.2

- Populate the AstroBox port input with the actual value 10721 when configuration is unset or blank, including before webview initialization.
- Use the same default for API connections and preserve saved custom ports.

## 0.2.1

- Add an editable AstroBox API port field above the sidebar action buttons.
- Save on Enter/blur, validate 1–65535, preserve the configured loopback host/protocol, and retain the setting across reloads.
- Wait for port saves before starting installation and keep VNC connected during AstroBox configuration changes.

## 0.2.0

- Install local resources through AstroBox Local API v2 from the sidebar, Command Palette or file context menu.
- Pair an independent Ed25519 client, keep its private key in VS Code SecretStorage, and use short-lived sessions.
- Explicitly select a connected AstroBox device, stream the file, submit its install task and show progress/native queue output.
- Guard device identity, canceled tracking and ambiguous submission results; retain atomic VNC rendering.
- Verify real API pairing, device/queue reads and upload cleanup; no real device installation was attempted.

## 0.1.1

- Stage an entire RFB FramebufferUpdate offscreen and present once, preventing partial-rectangle tearing during network fragmentation.
- Apply CopyRect against staged framebuffer contents; commit framebuffer resize with the completed update.
- Add fragmented, rapid alternating update, CopyRect and resize regression tests.
- Verify actual VM frame rendering, repeated device switching, hidden-view reconnection and disposable VM lifecycle.

## 0.1.0 (development)

- Initial independent Mirage device discovery, native simulator sidebar, shared VNC display/touch, auxiliary QMP controls, CLI boot and native file-based log channels.
