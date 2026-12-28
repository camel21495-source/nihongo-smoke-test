#!/usr/bin/env python3
"""导出外送盲审交接包 data/handoff/to_web_packet.md。"""

from __future__ import annotations

import json
import sys
from pathlib import Path

from qa_check import QUEUES_DIR, ROOT_DIR, load_seeds, read_jsonl

BATCH_ID = "smoke_batch_01"
HANDOFF_PATH = ROOT_DIR / "data" / "handoff" / "to_web_packet.md"


def export_handoff() -> Path:
    seeds = load_seeds()
    disputes = read_jsonl(QUEUES_DIR / "dispute.jsonl")

    lines: list[str] = [
        "# 日语学习词库盲审仲裁交接包",
        "",
        f"- **batch_id**: `{BATCH_ID}`",
        f"- **待仲裁条数**: `{len(disputes)}`",
        "",
        "## 盲审仲裁规则（请严格遵守）",
        "",
        "1. **只读底库锚点严禁修改**：每条记录附带的 `只读底库锚点`（尤其是 `kanji`、`kana`、`pitch_accent`、`pattern`）属于锁定硬事实，**绝对禁止**在裁决中改动。",
        "2. **三种裁决动作**：",
        "   - `ACCEPT`：确认原草稿无误（注意：回流脚本仍会重新执行本地硬校验，若存在简体字、假名篡改或漏目标词等硬伤，ACCEPT 会被拦截）。",
        "   - `REWRITE`：改写自然、地道、不含简体中文特有字且包含目标词/match_hint 的日语例句 `revised_example_ja` 及其简体中文翻译 `revised_example_zh`（回流脚本会自动用只读底库覆写假名/声调等锁定字段）。",
        "   - `DROP`：无法修复或建议废弃，直接移入隔离区。",
        "3. **严格 JSON 输出约束**：请只返回一个合法的 JSON 对象（可包裹在 ```json 代码块中），字段结构必须完全匹配下方模板：",
        "",
        "```json",
        json.dumps(
            {
                "batch_id": BATCH_ID,
                "verdicts": [
                    {
                        "draft_id": "...",
                        "lock_id": "...",
                        "decision": "ACCEPT|REWRITE|DROP",
                        "revised_example_ja": "...",
                        "revised_example_zh": "...",
                        "reason": "...",
                    }
                ],
            },
            ensure_ascii=False,
            indent=2,
        ),
        "```",
        "",
        "---",
        "",
        "## 待仲裁存疑条目清单",
        "",
    ]

    for idx, item in enumerate(disputes, start=1):
        draft_id = item.get("draft_id", "")
        lock_id = item.get("lock_id", "")
        seed = seeds.get(lock_id, {})
        lint_errors = item.get("lint_errors", [])

        lines.extend(
            [
                f"### 条目 {idx}：`{draft_id}`（lock_id: `{lock_id}`）",
                "",
                "#### 1. 只读底库锚点（严禁修改）",
                "```json",
                json.dumps(seed, ensure_ascii=False, indent=2),
                "```",
                "",
                "#### 2. 原草稿内容",
                "```json",
                json.dumps(item, ensure_ascii=False, indent=2),
                "```",
                "",
                "#### 3. 本地硬校验报错列表（`lint_errors`）",
            ]
        )
        for err in lint_errors:
            lines.append(f"- `{err}`")
        lines.append("")

    HANDOFF_PATH.parent.mkdir(parents=True, exist_ok=True)
    HANDOFF_PATH.write_text("\n".join(lines), encoding="utf-8", newline="\n")
    return HANDOFF_PATH


def main() -> int:
    out_path = export_handoff()
    print(f"[export_handoff] 已生成交接包: {out_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
