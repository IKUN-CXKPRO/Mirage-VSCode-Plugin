# Third-party notices

Mirage for VS Code original source: Copyright 2026 Mirage for VS Code contributors. Apache License 2.0; full text in LICENSE.

## Shipped runtime dependency

`ws` 8.23.1 — MIT, [upstream](https://github.com/websockets/ws). The complete original notice is retained at [licenses/ws-LICENSE.txt](licenses/ws-LICENSE.txt) in source and VSIX. It is bundled without optional native acceleration modules. No other third-party runtime JavaScript is bundled.

## Build and test dependencies

TypeScript / @types/vscode, esbuild, @vscode/vsce, @vscode/test-electron, @types/node and @types/ws are development-only. Their resolved transitive package versions and declared licenses are listed in [docs/DEPENDENCY_LICENSES.json](docs/DEPENDENCY_LICENSES.json), generated from package-lock.json. The Microsoft vsce-sign package has product-specific Microsoft terms (not Apache/MIT); it is a packaging-tool dependency, is not used to sign this unsigned local VSIX, and is never redistributed in this extension. JSZip is available under an MIT/GPL dual choice; this development workflow selects MIT. All development dependencies are excluded from VSIX; upstream notices remain in installed development dependencies. MIT, ISC, Apache-2.0, BSD and other declared permissive licenses in the development inventory are not relabeled as this project's copyright. The inventory also records any package that directs readers to its own license.

## Separate Mirage installation

Mirage and MirageKit are AGPL-3.0 software, distributed separately by their authors. QEMU and Mirage's other dependencies retain their own licenses. This extension does not distribute or link those binaries/libraries or copy their implementation. It invokes miragectl as a separate process and independently implements the observed file/socket protocols. Runtime hardware metadata is read from the user's installed/source files; no built-in Swift profile definitions are copied into this repository.

Protocol research and process separation do not grant a license to redistribute Mirage implementation under Apache-2.0. Any future copied or linked Mirage code requires separate license analysis and retention of its applicable license. No such code is included in this delivery.

noVNC was considered but is not included; the local RFB subset was implemented independently. No CDN code, firmware, user device keys or user runtime records are distributed.

License references: [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0), [ws MIT notice](https://github.com/websockets/ws/blob/master/LICENSE).
