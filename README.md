# 日语学习 App（微缩全链路冒烟测试版 PWA）

纯静态、免构建、零重型后端的离线日语学习 PWA 冒烟测试原型，用于验证「只读底库 → 自动硬校验分流 → 外部网页端盲审仲裁 → 回流裁决打包 → 热更新不丢进度」全链路数据管线。

## 授权与合规边界（四类区分）

1. **程序代码**：采用 **AGPL-3.0-only** 开源协议（详见 `package.json`）。
2. **项目原创讲解与例句**：采用 **CC BY-NC-SA 4.0**（署名-非商业性使用-相同方式共享 4.0 国际）协议授权。
3. **第三方开源底库**：保留原项目开源协议与署名（如后续接入 JMdict / KANJIDIC2 / UniDic 等开源词库时，须在致谢与清单中完整保留其原协议与来源说明）。
4. **商业词典零托管红线**：本仓库**绝不托管**任何商业词典正文、受版权保护的教材原文或未经授权的付费音频/例句数据；所有只读锚点仅来自开源底库或本项目原创测试种子。

## 目录结构

- `docs/`：进度记录与验证日志（`PROGRESS.md`）
- `data/raw/`：只读底库种子（`seed_vocab.jsonl`、`seed_grammar.jsonl`）
- `data/queues/`：QA 管线分流队列（`raw_draft_test.jsonl`、`passed_lint.jsonl`、`dispute.jsonl`、`quarantined.jsonl`、`verified.jsonl`）
- `data/handoff/`：人机协同/外部网页端盲审交接包（`to_web_packet.md`、`from_web_verdict.json`）
- `data/processed/`：最终发布包与热更新测试包（`pack_v1.0.0.json`、`pack_v1.0.1.json`、`manifest.json`）
- `scripts/`：Python 标准库零依赖管线脚本（`qa_check.py`、`export_handoff.py`、`apply_verdict.py`、`build_pack.py`）
- 根目录静态 PWA：`index.html`、`app.js`、`style.css`、`manifest.webmanifest`、`sw.js`

## 快速运行

无需安装 npm 依赖或打包工具，本地可直接用任意静态服务器启动预览（如 `python -m http.server 8080`）。
