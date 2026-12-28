#!/usr/bin/env python3
"""回流裁决脚本（阶段 B 运行）：读取 from_web_verdict.json 并安全合入 verified.jsonl。"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

from qa_check import QUEUES_DIR, ROOT_DIR, load_seeds, read_jsonl, validate_draft, write_jsonl

VERDICT_PATH = ROOT_DIR / "data" / "handoff" / "from_web_verdict.json"


def _merge_by_draft_id(
    existing: list[dict[str, Any]], incoming: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    """按 draft_id 去重合并，保证脚本可重复运行不翻倍。"""
    merged: dict[str, dict[str, Any]] = {}
    for item in existing:
        did = item.get("draft_id")
        if did:
            merged[did] = item
    for item in incoming:
        did = item.get("draft_id")
        if did:
            merged[did] = item
    return list(merged.values())


def _force_restore_readonly(draft: dict[str, Any], seed: dict[str, Any]) -> None:
    """强制以 seed 只读底库覆盖锁定字段，防止网页端误改硬事实。"""
    if seed.get("type") == "vocab":
        for field in ("kanji", "kana", "pitch_accent"):
            draft[field] = seed[field]
    elif seed.get("type") == "grammar":
        if "pattern" in seed:
            draft["pattern"] = seed["pattern"]


def apply_verdicts(verdict_path: Path | None = None) -> dict[str, int]:
    vpath = verdict_path or VERDICT_PATH
    if not vpath.exists():
        raise FileNotFoundError(f"未找到盲审裁决文件: {vpath}")

    payload = json.loads(vpath.read_text(encoding="utf-8"))
    verdicts = payload.get("verdicts", [])
    verdict_map: dict[str, dict[str, Any]] = {
        v["draft_id"]: v for v in verdicts if isinstance(v, dict) and v.get("draft_id")
    }

    seeds = load_seeds()
    passed_lint = read_jsonl(QUEUES_DIR / "passed_lint.jsonl")
    disputes = read_jsonl(QUEUES_DIR / "dispute.jsonl")
    quarantined = read_jsonl(QUEUES_DIR / "quarantined.jsonl")
    existing_verified = read_jsonl(QUEUES_DIR / "verified.jsonl")

    # 1. 先兜底校验 passed_lint 中的条目，确保绝无未通过条目混入 verified
    newly_verified: list[dict[str, Any]] = []
    for item in passed_lint:
        copy_item = dict(item)
        errs = validate_draft(copy_item, seeds)
        if not errs:
            copy_item["lint_errors"] = []
            copy_item["qa_status"] = copy_item.get("qa_status") or "lint_passed"
            newly_verified.append(copy_item)

    remaining_disputes: list[dict[str, Any]] = []
    newly_quarantined: list[dict[str, Any]] = []

    # 2. 逐条处理 dispute 队列中的裁决
    for item in disputes:
        draft = dict(item)
        draft_id = draft.get("draft_id", "")
        verdict = verdict_map.get(draft_id)

        if verdict is None:
            remaining_disputes.append(draft)
            continue

        decision = str(verdict.get("decision", "")).upper().strip()
        reason = str(verdict.get("reason", "")).strip()
        draft["verdict_decision"] = decision
        draft["verdict_reason"] = reason
        seed = seeds.get(draft.get("lock_id", ""))

        if decision == "DROP":
            draft["qa_status"] = "web_dropped"
            newly_quarantined.append(draft)
            continue

        if decision == "ACCEPT":
            # 即使网页端给 ACCEPT，也必须再过一次本地硬校验
            errs = validate_draft(draft, seeds)
            draft["lint_errors"] = errs
            if not errs:
                draft["qa_status"] = "web_arbitrated_passed"
                newly_verified.append(draft)
            else:
                if int(draft.get("retry_count", 0) or 0) >= 3:
                    draft["qa_status"] = "quarantined_max_retry"
                    newly_quarantined.append(draft)
                else:
                    draft["qa_status"] = "dispute_accept_rejected"
                    remaining_disputes.append(draft)
            continue

        if decision == "REWRITE":
            if seed is not None:
                _force_restore_readonly(draft, seed)
            if "revised_example_ja" in verdict and isinstance(verdict["revised_example_ja"], str):
                draft["example_ja"] = verdict["revised_example_ja"].strip()
            if "revised_example_zh" in verdict and isinstance(verdict["revised_example_zh"], str):
                draft["example_zh"] = verdict["revised_example_zh"].strip()

            draft["retry_count"] = int(draft.get("retry_count", 0) or 0) + 1
            errs = validate_draft(draft, seeds)
            draft["lint_errors"] = errs

            if not errs:
                draft["qa_status"] = "web_arbitrated_passed"
                newly_verified.append(draft)
            elif draft["retry_count"] >= 3:
                draft["qa_status"] = "quarantined_max_retry"
                newly_quarantined.append(draft)
            else:
                draft["qa_status"] = "dispute_rewrite_failed"
                remaining_disputes.append(draft)
            continue

        # 未知裁决动作：保守留在 dispute
        draft["qa_status"] = "dispute_unknown_decision"
        remaining_disputes.append(draft)

    # 3. 合并去重并剔除任何仍未通过硬校验的条目（防御性红线）
    final_verified_raw = _merge_by_draft_id(existing_verified, newly_verified)
    final_verified = [
        rec for rec in final_verified_raw if not validate_draft(rec, seeds)
    ]
    final_quarantined = _merge_by_draft_id(quarantined, newly_quarantined)

    # 若之前已进 verified 的条目仍在 dispute 里，不重复保留
    verified_ids = {rec["draft_id"] for rec in final_verified}
    final_disputes = [
        rec for rec in remaining_disputes if rec.get("draft_id") not in verified_ids
    ]

    write_jsonl(QUEUES_DIR / "verified.jsonl", final_verified)
    write_jsonl(QUEUES_DIR / "dispute.jsonl", final_disputes)
    write_jsonl(QUEUES_DIR / "quarantined.jsonl", final_quarantined)

    return {
        "verified": len(final_verified),
        "dispute_remaining": len(final_disputes),
        "quarantined": len(final_quarantined),
    }


def main() -> int:
    stats = apply_verdicts()
    print("[apply_verdict] 回流裁决完成")
    print(f"  verified          = {stats['verified']}")
    print(f"  dispute_remaining = {stats['dispute_remaining']}")
    print(f"  quarantined       = {stats['quarantined']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
