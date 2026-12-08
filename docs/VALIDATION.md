# Validation record

Date: 2026-12-08 (Asia/Shanghai). Release: 0.1.1. Machine: current macOS arm64. Editor: installed desktop VS Code 1.149.0. Mirage source baseline: d2de589b7f025c328f0be016d44865a01248d44e. Mirage source was not modified. Local test logs and screenshots remain in ignored `.local/`; no user runtime records, keys or firmware are committed.

## Verified

| Area | Evidence |
|---|---|
| Build/type checking | `npm run check`, `npm run build` passed against @types/vscode 1.95.0 |
| Regression tests | `npm test`: 11 passing; runtime identity, corruption/traversal rejection, UTF-8, ANSI chunk boundaries, pause/resume, truncation/replacement, clear offsets, QMP IDs/events, WS token/origin, fragmented RFB updates, CopyRect, resize, 24 rapid alternating update generations |
| Actual discovery | 11 real Library devices, 11 Profile metadata records, 2 already-running QEMU processes |
| Actual concurrent display | Two extra independent RFB clients attached to the same VM; another running device also attached; Mirage application remained running; original QEMU PIDs remained unchanged |
| Actual browser rendering | Extension Host test waits for Canvas frame confirmation (336×480), then requests and saves a PNG from the webview; the initial selected device was asleep/black, matching Mirage CLI screenshot |
| Actual non-black display | A newly provisioned disposable watch profile rendered a 432×514 onboarding screen. After the atomic-render fix, 5 complete updates were presented to each shared client; 244,707 nonzero RGB bytes in rendered output. Counts are received updates, not synthetic FPS |
| Touch/key path | Tap, 700 ms long press and 12-step drag sent over real VNC; profile-defined `home` down/up sent over auxiliary QMP on the disposable watch. User additionally reported controls work; not every firmware gesture outcome was automatically asserted |
| Native logs | 55 real OutputChannels discovered in the extension test; real Console file history read (56,498 bytes on original device; 3,796 bytes on disposable watch) |
| Device switching | Extension Host switched between both real running devices six times; final bridge has exactly one backend socket |
| Hidden view | Native sidebar hide command released the VNC bridge; reopening restored a frame and one socket; original VM PIDs unchanged |
| Start/restart/stop | Disposable Library with independent device storage and linked firmware: boot, duplicate boot prevention, restart to different PID, Previous Boot log files, auxiliary status query, stop all passed |
| Extension resource disposal | Disposing manager/session left disposable QEMU running; separate test controller then shut down only that test VM. Existing VMs unchanged |
| Package/install | `npm run package` generated dist/mirage-vscode-0.1.1.vsix; installed into an isolated extensions directory; VS Code lists `ikun-cxkpro.mirage-vscode@0.1.1` |

## Tearing fix

User reported partial-frame tearing when scrolling high-FPS pages, unlike native Mirage. Previous renderer applied each RFB rectangle directly to visible Canvas. A network read can yield after some rectangles, exposing mixed generations. Release 0.1.1 stages all rectangles in a separate Canvas and presents only after the complete FramebufferUpdate; CopyRect and resize follow the same transaction boundary. Fragmented-rectangle and rapid-update tests prove no partial generation is exposed. Actual VNC/browser regression passed. The user's exact high-FPS page still needs their visual retest; no claim of that manual observation is made here.

## Not verified / limits

- Windows and Linux are implemented architecturally but have not been run on those operating systems. Windows QMP touch timing remains unverified on Windows.
- Cursor, Windsurf, VSCodium, Insiders and other editor variants have not been individually tested.
- Remote SSH, WSL and Dev Containers: local UI Extension Host declared, no end-to-end remote session acceptance yet.
- Actual drag/drop into Secondary Side Bar and cross-launch layout persistence are supported by native movable view registration, but not visually verified in this run. No internal layout API is used.
- No hours-long memory/CPU soak test or multi-gigabyte log throughput benchmark; resource/socket bounds and repeated switch/hide cycles have been checked.
- Log replacement and truncation tests cover inode changes and observed size shrink. A file truncated and regrown beyond the prior offset between two polls can currently evade shrink detection; Previous Boot files remain accessible.
- Native log auto-scroll uses VS Code's own output panel behavior. Not all terminal cursor manipulation can be represented in plain OutputChannel text; ANSI controls are stripped and original files preserved.
- Built-in shape/key metadata requires a Mirage source checkout until upstream provides machine-readable full profiles. Unsupported Swift declaration syntax is not guessed.
- Runtime dependency audit reports zero advisories for shipped `ws`. The current development-only vsce toolchain reports two moderate advisories through minimatch; these packages are not included in VSIX. No `--force` major downgrade or unsupported dependency override was applied.

## Reproduction

Use README development commands. Real protocol test sends input to existing VMs. Lifecycle test confines boot/stop to a freshly created test Library, cleans its device storage, and verifies existing VM PIDs stay unchanged. Integration test uses a unique isolated editor user-data directory per run, so it can run alongside an ordinary editor instance.

## 0.2.0 AstroBox addition (2026-12-08)

17 automated tests pass, including six AstroBox protocol cases. Real Local API v2 pairing (human-approved), signed session, native SecretStorage, 15 saved-device records, queue status and file upload/delete passed in the actual Extension Host. No devices were connected, so no real installation was enqueued; the implementation refuses when there is no connected target. Actual target-device installation and platform variants remain unverified. The regular real Mirage Extension Host regression still passes (11 devices, 2 running, 55 native log channels, 6 switch cycles, hide/reopen and completed framebuffer PNG capture). See docs/ASTROBOX.md for reproduction and operational details.

## 0.2.1 port field

17 tests and the real Mirage Extension Host regression passed. The port input is registered above the footer buttons. Integration verification saved port 19021 to the isolated editor user configuration, rejected port 0, restored the previous value, and verified that the VNC generation remained unchanged. API pairing/installation was not rerun for this UI/configuration change.

## 0.2.2 visible default port

18 tests passed. Real Extension Host regression explicitly set an empty AstroBox URL configuration and verified the generated input has `value="10721"`, then saved a custom port and verified it remained effective. VNC generation stayed unchanged and real framebuffer/switch/hide checks passed. The API client uses the same default for missing/blank configuration; the UI value is not only placeholder text.
