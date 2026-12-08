# Changelog

## 0.1.1

- Stage an entire RFB FramebufferUpdate offscreen and present once, preventing partial-rectangle tearing during network fragmentation.
- Apply CopyRect against staged framebuffer contents; commit framebuffer resize with the completed update.
- Add fragmented, rapid alternating update, CopyRect and resize regression tests.
- Verify actual VM frame rendering, repeated device switching, hidden-view reconnection and disposable VM lifecycle.

## 0.1.0 (development)

- Initial independent Mirage device discovery, native simulator sidebar, shared VNC display/touch, auxiliary QMP controls, CLI boot and native file-based log channels.
