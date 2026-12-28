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
