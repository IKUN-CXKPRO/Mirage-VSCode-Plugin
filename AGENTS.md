# Mirage for VS Code

Implement independently in TypeScript under Apache-2.0. Mirage is a separate AGPL program; do not copy its implementation or bundle its binaries/data. Never modify Mirage source without documenting necessity. Read ARCHITECTURE.md before changing protocol code.

Use stable VS Code APIs, a movable WebviewView, local UI extension host, loopback authenticated bridges, and file-based log readers. Never attach Console or primary QMP. Never terminate VMs during extension disposal. All device identity and input routing use UUID plus connection generation. No fixed models, dimensions, ports or user paths.

Run npm run check, npm test, npm run build, npm run package. Real VM verification is additional, never substitute mocks for acceptance. Record untested cases honestly. Commit individual coherent changes; never push without explicit authorization. Keep runtime data, firmware, secrets, node_modules and dist out of Git.
