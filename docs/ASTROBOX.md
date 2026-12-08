# AstroBox local API integration

## Usage / 使用

1. 启动桌面 AstroBox，在设置中开启“允许本地 API 控制 AstroBox”。无需开启局域网访问。
2. 在 AstroBox 中连接目标设备。Mirage 虚拟机需要先通过 AstroBox 的设备连接功能连接；插件不读取 Mirage 的设备密钥、不代替 AstroBox 进行蓝牙/模拟器连接。
3. 运行 **Mirage: Connect to AstroBox / 连接 AstroBox**，首次使用时在 AstroBox 中批准 **Mirage for VS Code** 配对。也可直接执行安装，配对会在需要时自动发起。
4. 点击 Mirage 侧边栏的“安装”，或运行 **Mirage: Install File via AstroBox / 通过 AstroBox 安装文件**，选择本机文件。也可在资源管理器右键文件选择此命令。
5. 在选择器中明确选择 AstroBox 中已连接的目标设备。选择器同时显示名称和 AstroBox deviceId；这不是 Mirage 视图当前选择的设备。切换 Mirage 视图不会改变已经提交的安装目标。
6. 文件以 multipart 上传，随后交给 AstroBox 的安装队列；插件跟踪任务到成功、失败、取消或 10 分钟超时。支持的文件类型及资源解析由 AstroBox 决定，插件不解包或执行安装包。

**Mirage: Show AstroBox Install Queue / 显示 AstroBox 安装队列** 将当前队列状态写入原生 **Mirage: AstroBox** 输出通道。

进度通知上的“取消”只取消本地上传/跟踪操作。任务已经提交后，取消跟踪、关闭插件或退出编辑器不会取消 AstroBox 安装；需要停止安装时应在 AstroBox 中操作。若提交响应丢失，插件不会自动重试，避免重复安装；先检查 AstroBox 队列再决定是否重试。上传被明确拒绝入队时尝试清理该上传；结果不确定时交给服务器保留/过期处理，避免删除正在使用的资源。

侧边栏底部按钮上方的 **AstroBox API端口** 输入框可直接修改端口（1–65535）；按回车或移开焦点保存至用户设置，重载后保留。只改变端口，保留已有协议和回环主机。也会同步设置页中的外部修改。

可选设置：`mirage.astrobox.apiUrl`，默认 `http://127.0.0.1:10721`。允许本机回环 HTTP(S) 的自定义端口。拒绝 LAN/公网地址、URL 凭据、路径、查询参数和重定向。使用本地 UI Extension Host；远程文件请先下载至本机。AstroBox Local API v2 是必要条件；不回退到不能指定设备的旧版全局安装接口。

## Implementation

The client is independently implemented with Node's crypto, fetch/FormData and file-backed Blob; no runtime dependency was added and no AstroBox implementation is bundled. Public protocol behavior was checked against the [official AstroBox CLI source and README](https://github.com/AstralSightStudios/AstroBoxCli) and the installed AstroBox API. That repository is a reference, not a runtime dependency.

| Endpoint | Purpose |
|---|---|
| `POST /v2/auth/pairing-requests` | Register Ed25519 public key and request user authorization |
| `GET /v2/auth/pairing-requests/:id` | Observe grant, rejection or expiration |
| `POST /v2/auth/challenges` | Obtain challenge for SHA-256 public-key fingerprint |
| `POST /v2/auth/sessions` | Submit Ed25519 challenge signature, obtain short-lived Bearer session |
| `GET /v2/devices` | List and whitelist public device identity/connection state |
| `POST /v2/uploads` | Stream selected local file as multipart `file` |
| `DELETE /v2/uploads/:id` | Clean up test or definitively rejected upload |
| `POST /v2/queue/install` | Submit `{deviceId, uploadId}` |
| `GET /v2/queue/tasks/:id` | Track exact task and verify its deviceId |
| `GET /v2/queue/status` | Show per-device queues |

Requested scopes: `device.read`, `resource.install`, `resource.control` (upload/cleanup), `queue.read`. No device control, provider control or queue start/stop permission is requested. The user can restrict granted devices in AstroBox. The private key is scoped to API origin and stored in VS Code SecretStorage. Bearer tokens stay in memory, are refreshed after expiry/one definitive 401, and are never sent to the webview or written to output. Device authentication keys returned by the API are stripped from the returned device list.

API responses are capped at 2 MiB; ordinary requests have 10 s timeouts, upload 120 s, and enqueue 30 s. Pairing waits at most 5 minutes and can be canceled. Install submissions are not retried after transport failures; a definitive unauthorized response may refresh authentication once. File content is streamed from disk, not copied into a full in-memory archive. Requests reject redirects and use only the configured loopback origin.

## Verification

2026-12-08, macOS, installed AstroBox + VS Code 1.149.0:

- A real pairing was approved by the user for the isolated test editor profile.
- Native VS Code SecretStorage identity, signed challenge/session, device and queue reads passed.
- 15 saved devices returned; 0 connected at verification time.
- A dedicated harmless test text file was uploaded and deleted using the real API.
- The install flow rejects before upload/enqueue when no connected target is available; no real enqueue was exercised.
- No resource was installed on a user device. Real device installation/progress is not marked verified.
- Protocol tests cover crypto signature verification, pairing denial, concurrent authentication, session refresh, secret stripping, file bytes/multipart, explicit target ID, task response, cleanup, URL restrictions, cancellation and no retry after ambiguous enqueue.
- Existing real Mirage framebuffer/log/switch/hide tests continue to pass.

Run `npm run test:astrobox` for the opt-in real API check. It launches an isolated editor profile and may require manual approval in AstroBox. It never enqueues an installation. Its authorized client identity is separate from a normal VS Code profile, so the normal editor may request its own pairing on first use. Runtime reports stay in ignored `.local/`.
