# 微缩全链路冒烟测试版 · 进度与自检记录

## 阶段 A（前半程：只读底库 → 硬校验分流 → 盲审交接包 & 预置脚本/PWA）

| 步骤 | 任务内容 | 状态 | 自检结果 |
| --- | --- | --- | --- |
| 1 | 建立最小目录与协议占位（`README.md`、`package.json`、`docs/PROGRESS.md`） | 已完成 | 四类授权声明已写入，`package.json` 标记 `AGPL-3.0-only`，目录齐备 |
| 2 | 写入只读底库与投毒测试种子（`seed_vocab.jsonl` 10 条、`seed_grammar.jsonl` 3 条、`raw_draft_test.jsonl` 6 条） | 已完成 | 字段、数值、投毒样本严格按规范写入，JSONL 逐行校验通过 |
| 3 | 编写并运行硬校验脚本 `scripts/qa_check.py` | 已完成 | `passed_lint=3`（d_0001~0003）、`dispute=2`（bad_0001、bad_0002）、`quarantined=1`（bad_0003） |
| 4 | 编写并运行外送交接包脚本 `scripts/export_handoff.py` | 已完成 | 已生成 `data/handoff/to_web_packet.md`（`batch_id="smoke_batch_01"`，含底库锚点、原草稿、报错与 JSON 约束） |
| 5 | 预先编写回流裁决脚本 `scripts/apply_verdict.py` | 已预写（待阶段 B 运行） | 通过 `python -m py_compile` 语法检查 |
| 6 | 预先编写打包脚本 `scripts/build_pack.py` | 已预写（待阶段 B 运行） | 通过 `python -m py_compile` 语法检查 |
| 7 | 预先搭建纯静态离线 PWA 原型（`index.html`、`app.js`、`style.css`、`manifest.webmanifest`、`sw.js`） | 已完成 | 查词/变形还原/声调/汉吴音对比/朗读、物理分离背词、四段式语法卡、复习/刷题模式、JSON 智能合并与 MD 导出、热更新模拟按钮与状态页全部就位 |

## 阶段 B（网页端盲审回流、安全断言与本地服务启动）

- [x] 将 `data/handoff/to_web_packet.md` 上传至新开的 Gemini 网页端对话进行盲审仲裁
- [x] 将网页端返回的 JSON 原样保存至 `data/handoff/from_web_verdict.json`（核对字段格式完全合规，无瑕疵）
- [x] 运行 `python scripts/apply_verdict.py`：`verified=5`（`d_0001`、`d_0002`、`d_0003`、`bad_0001`、`bad_0002`）、`dispute_remaining=0`、`quarantined=1`（`bad_0003`）
- [x] 运行 `python scripts/build_pack.py`：生成 `data/processed/pack_v1.0.0.json`、`data/processed/pack_v1.0.1.json`、`data/processed/manifest.json`
- [x] 自动化安全断言全部通过：
  - `bad_0002` 只读假名已强制恢复为底库锁定值 `たべる`，`bad_0001` 与 `bad_0002` 标记 `web_arbitrated_passed`
  - `bad_0003` 保留在 `quarantined.jsonl`，两个发布包均完全不含“江户时代武士用刀劈开”伪语源文本
  - `pack_v1.0.1.json` 相对 `pack_v1.0.0.json` 仅在 `w_0001` 的中文例句末尾追加 ` [v1.0.1修订]`，`id="w_0001"` 保持不变
- [x] 启动后台本地静态服务：`http://127.0.0.1:8000`（`python -m http.server 8000 --bind 127.0.0.1`）

## 阶段 C（Tauri 2 + GitHub Actions 双端云端构建骨架）

- [x] 编写运行时瘦身脚本 `scripts/sync_www.py`：白名单复制 8 个运行时静态文件至 `www/`，自动校验无敏感目录且无 `bad_0003` 伪语源文本
- [x] 适配 `app.js`：检测 `window.__TAURI_INTERNALS__` 时跳过 Service Worker 注册，并在“关于 / 状态”页展示运行环境（Web / Tauri App）与安卓 WebView TTS 占位提示
- [x] 生成 1024x1024 占位图标 `app-icon.png` 并搭建 `src-tauri/` 基础骨架（`Cargo.toml`、`build.rs`、`src/main.rs`、`src/lib.rs`、`capabilities/default.json`、`tauri.conf.json`）
- [x] 更新 `package.json`（保留 `AGPL-3.0-only`，加入 `@tauri-apps/cli ^2.13.0` 与 `sync:www` / `tauri` 脚本）与 `.gitignore`
- [x] 创建 `.github/workflows/release-app.yml`（支持 `v*` 标签自动发布 Release 与 `workflow_dispatch` 手动调试构建 Windows `.exe` + Android `debug.apk`）

### 下一步在 GitHub 上的操作步骤
1. 在 GitHub 仓库打开 **Settings → Actions → General → Workflow permissions**，勾选 **Read and write permissions** 并保存。
2. 将当前仓库代码提交并推送到 GitHub（`git init` / `git add .` / `git commit` / `git push`）。
3. 推送测试标签 `git tag v0.1.0-test && git push origin v0.1.0-test`（或在 Actions 页面手动点击 `workflow_dispatch`），等待云端自动产出 Windows `.exe` 与 Android `.apk`。

## 阶段 D（GitHub Actions #2 双端产物本地联合实测）

- **测试时间**：2026-12-28（构建：`Release App (Windows & Android) #2`）
- **产物核对**：解压至 `%TEMP%\nihongo-smoke-test-artifacts`（仓库保持干净）
  - Windows：`NihongoSmokeTest_0.1.0_x64-setup.exe`（1.79 MB），安装后目录 `C:\Users\30787\AppData\Local\NihongoSmokeTest` 共 2 个文件（8.22 MB），注册表卸载项正常，无敏感目录。
  - Android：`NihongoSmokeTest-main-debug.apk`（118.16 MB，debug 未 strip 符号库），成功安装至 MuMu 模拟器（`127.0.0.1:16384`，Android 15，`com.android.webview 110.0.5481.154.1`），包名 `io.github.local.nihongosmoketest`。
- **实测结论**：
  - **Windows 端（阻塞）**：安装与进程启动正常，但主窗口持续白屏；CDP 探测显示页面停在 `url: ""` 且无 Renderer 进程，测试 `--no-proxy-server` 与 `--disable-gpu` 均未解除（本机 WebView2 Runtime 为 `159.0.4402.78`，日志报 `failed to set WebView dpi awareness of 2`）。受白屏阻塞，Windows 端 WebView 交互项暂无法点选。
  - **Android 端（主链路通过）**：冷启动 1.14 秒正常渲染，无闪退/404/CORS/JS 控制台报错；“关于 / 状态”页正确显示 `当前运行环境: Tauri App`、`verified=5`、`dispute=0`、`quarantined=1`；点击朗读按预期触发降级提示“当前浏览器不支持 speechSynthesis 语音朗读”。
- **待确认后修复项**：P0 排查并修复 Windows 端 WebView2 白屏；P1 接入原生 TTS、`tauri-plugin-dialog`/`fs` 替代 `<a download>` 落盘、`tauri-plugin-opener` 外部浏览器打开外链并替换占位 GitHub 纠错地址。
- **修复落地（待推送触发 Actions #3 云端编译复测）**：
  - **P0 Windows 白屏**：CDP 实测定位为 WebView2 Renderer 沙盒崩溃（`Render process gone`，加 `--no-sandbox` 即正常加载 `http://tauri.localhost/`）；已在 `src-tauri/tauri.conf.json` 开启 `withGlobalTauri: true` 并为窗口配置 `additionalBrowserArgs: "--no-sandbox"`。
  - **P1 原生 TTS**：接入 `tauri-plugin-tts = "0.3"` 与 `"tts:default"` 权限，`app.js` 在 Tauri 端优先调用 `plugin:tts|speak`（`ja-JP`），失败时自动回退浏览器 `speechSynthesis`。
  - **P1 原生文件导出**：`src-tauri/src/lib.rs` 新增 `export_text_file` 命令（桌面端通过 `tauri-plugin-dialog` 弹出原生另存为框落盘，移动端直写下载/应用数据目录并返回路径），`app.js` 优先调用并保留纯浏览器 `<a download>` 回退。
  - **P2 外链打开与仓库地址修正**：接入 `tauri-plugin-opener = "2"` 与 `open_external_url` 命令，拦截 Tauri 内所有 `http/https` 外链交由系统默认浏览器打开，并将纠错链接更新为 `camel21495-source/nihongo-smoke-test`。
