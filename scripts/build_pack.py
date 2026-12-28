#!/usr/bin/env python3
"""打包脚本（阶段 B 运行）：仅合并只读底库与 verified.jsonl，严禁混入 dispute 或 quarantined。"""

from __future__ import annotations

import copy
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from qa_check import QUEUES_DIR, RAW_DIR, ROOT_DIR, read_jsonl

PROCESSED_DIR = ROOT_DIR / "data" / "processed"


def _count_jsonl_lines(path: Path) -> int:
    """仅用于 manifest.json 统计计数，绝不读取内容用于打包。"""
    if not path.exists():
        return 0
    with path.open("r", encoding="utf-8") as f:
        return sum(1 for line in f if line.strip())


def build_packs() -> dict[str, Any]:
    seed_vocab = read_jsonl(RAW_DIR / "seed_vocab.jsonl")
    seed_grammar = read_jsonl(RAW_DIR / "seed_grammar.jsonl")
    # 严格只读取 verified.jsonl，严禁读取 dispute.jsonl 或 quarantined.jsonl 内容
    verified_items = read_jsonl(QUEUES_DIR / "verified.jsonl")

    verified_by_lock: dict[str, list[dict[str, Any]]] = {}
    for v in verified_items:
        lock_id = v.get("lock_id", "")
        if lock_id:
            verified_by_lock.setdefault(lock_id, []).append(v)

    vocab_entries: list[dict[str, Any]] = []
    for item in seed_vocab:
        entry = dict(item)
        matched = verified_by_lock.get(entry["id"], [])
        if matched:
            entry["examples"] = [
                {
                    "draft_id": m.get("draft_id"),
                    "example_ja": m.get("example_ja", ""),
                    "example_zh": m.get("example_zh", ""),
                    "qa_status": m.get("qa_status", "lint_passed"),
                    "etymology_tier": m.get("etymology_tier", "unknown"),
                    "anchor_source": m.get("anchor_source", ""),
                }
                for m in matched
            ]
            # 取首条通过校验的例句作为主展示例句
            entry["example_ja"] = entry["examples"][0]["example_ja"]
            entry["example_zh"] = entry["examples"][0]["example_zh"]
            entry["qa_status"] = entry["examples"][0]["qa_status"]
        else:
            entry["examples"] = []
            entry["qa_status"] = "seed_only"
        vocab_entries.append(entry)

    grammar_entries: list[dict[str, Any]] = []
    for item in seed_grammar:
        entry = dict(item)
        matched = verified_by_lock.get(entry["id"], [])
        if matched:
            entry["qa_status"] = matched[0].get("qa_status", "lint_passed")
            entry["verified_examples"] = [
                {
                    "draft_id": m.get("draft_id"),
                    "example_ja": m.get("example_ja", ""),
                    "example_zh": m.get("example_zh", ""),
                    "qa_status": m.get("qa_status", "lint_passed"),
                }
                for m in matched
            ]
        else:
            entry["qa_status"] = "seed_only"
            entry["verified_examples"] = []
        grammar_entries.append(entry)

    built_at = datetime.now(timezone.utc).isoformat()
    pipeline_stats = {
        "seed_vocab": len(seed_vocab),
        "seed_grammar": len(seed_grammar),
        "verified": len(verified_items),
        "dispute_remaining": _count_jsonl_lines(QUEUES_DIR / "dispute.jsonl"),
        "quarantined": _count_jsonl_lines(QUEUES_DIR / "quarantined.jsonl"),
    }

    pack_v1_0_0 = {
        "pack_version": "1.0.0",
        "built_at": built_at,
        "license_notice": "代码 AGPL-3.0-only；原创讲解与例句 CC BY-NC-SA 4.0；绝不托管商业词典。",
        "pipeline_stats": pipeline_stats,
        "vocab": vocab_entries,
        "grammar": grammar_entries,
    }

    # 生成模拟热更新包 v1.0.1：仅在 w_0001 的中文例句末尾追加 " [v1.0.1修订]"，保持 id="w_0001" 不变
    pack_v1_0_1 = copy.deepcopy(pack_v1_0_0)
    pack_v1_0_1["pack_version"] = "1.0.1"
    for entry in pack_v1_0_1["vocab"]:
        if entry.get("id") == "w_0001":
            suffix = " [v1.0.1修订]"
            if entry.get("example_zh") and not entry["example_zh"].endswith(suffix):
                entry["example_zh"] += suffix
            if entry.get("examples"):
                first_ex = entry["examples"][0]
                if first_ex.get("example_zh") and not first_ex["example_zh"].endswith(suffix):
                    first_ex["example_zh"] += suffix
            break

    manifest = {
        "latest_version": "1.0.0",
        "built_at": built_at,
        "available_packs": [
            {"version": "1.0.0", "file": "data/processed/pack_v1.0.0.json"},
            {"version": "1.0.1", "file": "data/processed/pack_v1.0.1.json"},
        ],
        "pipeline_stats": pipeline_stats,
    }

    PROCESSED_DIR.mkdir(parents=True, exist_ok=True)
    (PROCESSED_DIR / "pack_v1.0.0.json").write_text(
        json.dumps(pack_v1_0_0, ensure_ascii=False, indent=2), encoding="utf-8", newline="\n"
    )
    (PROCESSED_DIR / "pack_v1.0.1.json").write_text(
        json.dumps(pack_v1_0_1, ensure_ascii=False, indent=2), encoding="utf-8", newline="\n"
    )
    (PROCESSED_DIR / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8", newline="\n"
    )
    return manifest


def main() -> int:
    manifest = build_packs()
    print("[build_pack] 打包完成")
    print(f"  stats = {manifest['pipeline_stats']}")
    print(f"  files = pack_v1.0.0.json, pack_v1.0.1.json, manifest.json")
    return 0


if __name__ == "__main__":
    sys.exit(main())
