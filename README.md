# Mirage for VS Code

在编辑器侧边栏显示并操作真实 Mirage 虚拟机，在原生「输出」面板查看设备日志。插件与 Mirage 是独立项目，不包含模拟器、固件或设备数据。

## 安装与使用

1. 安装并配置 Mirage，至少创建一台设备。启动设备也可在插件内完成，但需要 Mirage 的 `miragectl`。
2. 在 VS Code 中运行 **Extensions: Install from VSIX…**，选择 `dist/mirage-vscode-0.2.1.vsix`。
3. 运行 **Mirage: Show Simulator / 显示模拟器**，选择设备。运行中的设备会自动连接。
4. 右键 Mirage 视图标题，选择 **Move View → Secondary Side Bar / 移动视图 → 辅助侧边栏**，或拖动视图容器至右侧。编辑器会记住布局；插件不调用内部布局 API。
5. 点击、拖动、按住触屏或使用滚轮滑动；Profile 有硬件按键时，底部显示对应按钮，支持按住。
6. **Mirage: Show Device Logs / 显示设备日志** 选择 Console、QEMU、任意 UART 或 Previous Boot 来源，在底部原生「输出」面板查看。

视图工具栏提供启动、停止、重启、重连、PNG 截图、日志和缩放。截图来自完整的 VNC Canvas 画面，不使用系统截屏。关闭视图或编辑器仅释放插件连接，保持虚拟机运行。插件没有 Shell/NSH 输入功能，不占用 Console Socket。

## 通过 AstroBox 安装文件

启动 AstroBox，开启“允许本地 API 控制”，并在 AstroBox 中连接目标设备。点击 Mirage 视图的“安装”，或右键本地资源文件选择 **Mirage: 通过 AstroBox 安装文件**；首次在 AstroBox 批准配对后，选择已连接的 AstroBox 目标设备即可上传、入队并查看进度。

安装目标由 AstroBox 设备选择器明确指定，与 Mirage 视图当前设备相互独立。**Mirage: 显示 AstroBox 安装队列** 在原生 **Mirage: AstroBox** 输出通道展示队列。取消跟踪或关闭编辑器不会取消已经提交的安装。需要 Local API v2；无需开启局域网访问。底部操作按钮上方提供“AstroBox API端口”输入框，按回车或移开焦点自动保存。默认地址 `http://127.0.0.1:10721`，也可用 `mirage.astrobox.apiUrl` 设置其他本机端口。

真实配对、设备/队列查询和上传清理已通过；验证时无在线 AstroBox 设备，未测试真实设备安装。完整说明见 [AstroBox 接入文档](docs/ASTROBOX.md)。

## 自动发现与设置

Library 优先级：`mirage.libraryPath` → `MIRAGE_LIBRARY` → `miragectl library` → Mirage 的系统配置 → 平台默认目录。无需手工输入通信端口。

| 设置 | 用途 |
|---|---|
| `mirage.libraryPath` | 可选的 Library 覆盖路径 |
| `mirage.cliPath` | 可选的 miragectl 路径；默认搜索 PATH 和 Mirage 源码构建目录 |
| `mirage.executablePath` | 可选的 QEMU 路径，传给 CLI 的 `MIRAGE_QEMU` |
| `mirage.sourcePath` | 可选的 Mirage 源码目录，用于内置 Profile 元数据及 CLI 发现 |
| `mirage.autoConnect` / `mirage.autoReconnect` | 自动连接与断线重连，默认开启 |
| `mirage.showDeviceFrame` | 简洁外框，默认开启 |
| `mirage.log.historyLines` | 新日志通道初始历史行数，默认 1000，读取上限 2 MiB |
| `mirage.display.maxFps` | 增量更新请求上限，默认 30；不是伪造的显示帧率 |
| `mirage.display.pauseWhenHidden` | 视图隐藏时释放 VNC 连接，默认开启 |

自定义 `Profiles/*.json` 优先。当前 Mirage CLI 不输出完整 Profile JSON；macOS 会从 Mirage.app 的 `MirageSourceRoot` 自动寻找源码。没有源码时仍可通过 VNC 获取真实尺寸并显示触屏，但内置屏幕形状及硬件按键元数据不可用，视图会提示设置 `mirage.sourcePath`。没有固定型号表。

`miragectl` 不在 PATH 时，可以在 Mirage 源码目录构建：

```sh
swift build --package-path Packages/MirageKit --product miragectl
```

然后设置 `mirage.cliPath`。插件不会自行下载或重新编译 Mirage。

## 日志操作

日志通道按设备 UUID 和来源分离；切换显示设备不会停止后台日志读取。暂停后恢复会继续读取未显示字节。清空仅清除输出显示并跳过当前未读内容，保留原始日志文件。暂停、清空、打开原始日志命令作用于最近通过 Mirage 选择的日志来源。原生输出面板自身控制自动滚动及滚动锁定。

初始历史有 2 MiB 上限；每次增量最多读取 256 KiB。超高吞吐下先保留在磁盘，读取可能暂时滞后。ANSI 颜色和终端控制序列会被移除；原始内容仍在日志文件中。不添加推测的 INFO/WARN 级别。

## 开发与测试

需要 Node.js 22+、npm 和桌面 VS Code 1.95+。

```sh
npm ci
npm run check
npm test
npm run build
npm run package
```

按 F5 启动独立 Extension Development Host。产物位于 `dist/`；构建输出、运行数据和测试虚拟机不进入 Git。

```sh
npm run test:extension    # 本机真实设备、Canvas 和原生 OutputChannel；使用隔离用户目录
npm run test:real         # 对已有运行设备连接共享 VNC，并发送点击、长按、拖动
npm run test:astrobox     # 实际 AstroBox 配对/设备/队列/上传清理，不提交安装
npm run test:lifecycle    # 临时 Library + 新设备：启动、重启、停止，之后清理
```

`test:real` 会改变已有设备的触屏状态；仅在适合交互测试时运行。生命周期测试复用固件目录的只读链接，创建独立设备存储；从不关闭已有设备。`MIRAGE_TEST_KEYS=1 npm run test:lifecycle` 自动选择有按键的 Profile。`VSCODE_EXECUTABLE` 可覆盖集成测试使用的编辑器可执行文件。

完整技术说明见 [ARCHITECTURE.md](ARCHITECTURE.md)、[协议](docs/PROTOCOL.md)、[验证记录](docs/VALIDATION.md) 和 [路线](ROADMAP.md)。

## 兼容性与限制

已在当前 macOS + VS Code 1.149.0 + 本机 Mirage 验证真实连接。Windows 的回环 TCP、QMP 触屏排序及 Linux Unix Socket 已纳入实现；这两平台、其他衍生编辑器、Remote SSH/WSL/Dev Containers 尚未实机验证。插件声明 `extensionKind: ui`，连接本地 Mirage，不支持浏览器版编辑器。

辅助 QMP 被其他工具占用时会明确失败，不回退抢占 Mirage 主 QMP。画面连接不依赖 QMP。运行状态需要 PID、可执行路径及可用的 VNC 端点进程参数验证；无法确认时显示未知并拒绝自动控制。尚未完成长时间内存压力验收。

## License

插件原创代码采用 Apache-2.0，见 [LICENSE](LICENSE)。唯一随插件捆绑的运行依赖是 MIT 的 `ws`，保留其原版权及许可证。Mirage 仍为独立的 AGPL-3.0 项目，通过文件、CLI 和 Socket 接口交互，不重新标记 Mirage 的许可证、不分发其代码或二进制。详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
