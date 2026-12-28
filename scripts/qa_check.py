#!/usr/bin/env python3
"""硬校验与自动分流脚本（仅依赖 Python 标准库，可选自动挂载 SudachiPy）。"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

# 项目根目录定位
ROOT_DIR = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT_DIR / "data" / "raw"
QUEUES_DIR = ROOT_DIR / "data" / "queues"

# 简体中文特有字黑名单（严格排除日本新字体，防止误杀合法日语汉字）
SIMPLIFIED_CN_CHARS = set(
    "电车认确发气转铁驿书动见开东门"
    "时语说读听买卖长头风飞马鸟鱼龙"
    "广应关欢乐极检简经决练联临录论"
    "满难农权热设识师术岁孙统团图卫"
    "问务习细显现线乡响"
)

# 可选自动挂载 SudachiPy（未安装时静默降级为纯标准库匹配）
_SUDACHI_TOKENIZER = None
_SUDACHI_SPLIT_MODE = None
try:
    from sudachipy import dictionary as _sudachi_dict  # type: ignore
    from sudachipy import tokenizer as _sudachi_tok  # type: ignore

    _SUDACHI_TOKENIZER = _sudachi_dict.Dictionary().create()
    _SUDACHI_SPLIT_MODE = _sudachi_tok.Tokenizer.SplitMode.C
except Exception:
    _SUDACHI_TOKENIZER = None
    _SUDACHI_SPLIT_MODE = None


def read_jsonl(path: Path) -> list[dict[str, Any]]:
    if not path.exists():
        return []
    records: list[dict[str, Any]] = []
    with path.open("r", encoding="utf-8") as f:
        for line_no, raw_line in enumerate(f, start=1):
            line = raw_line.strip()
            if not line:
                continue
            try:
                records.append(json.loads(line))
            except json.JSONDecodeError as exc:
                raise ValueError(f"{path.name} 第 {line_no} 行 JSON 解析失败: {exc}") from exc
    return records


def write_jsonl(path: Path, records: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="\n") as f:
        for rec in records:
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")


def load_seeds() -> dict[str, dict[str, Any]]:
    """加载只读底库（词汇 + 语法）并按 id 建立索引。"""
    seeds: dict[str, dict[str, Any]] = {}
    for filename in ("seed_vocab.jsonl", "seed_grammar.jsonl"):
        for item in read_jsonl(RAW_DIR / filename):
            seeds[item["id"]] = item
    return seeds


def _target_present(example_ja: str, seed: dict[str, Any]) -> bool:
    """检查目标词或 match_hint 是否出现在日语例句中（可选使用 SudachiPy 原型还原）。"""
    hints: list[str] = []
    for key in ("match_hint", "kanji", "kana"):
        val = seed.get(key)
        if isinstance(val, str) and val.strip():
            hints.append(val.strip())
    pattern = seed.get("pattern")
    if isinstance(pattern, str) and pattern.strip():
        cleaned = pattern.replace("～", "").replace("~", "").strip()
        if cleaned:
            hints.append(cleaned)

    if any(h in example_ja for h in hints):
        return True

    if _SUDACHI_TOKENIZER is not None and _SUDACHI_SPLIT_MODE is not None:
        lemmas = {
            m.dictionary_form()
            for m in _SUDACHI_TOKENIZER.tokenize(example_ja, _SUDACHI_SPLIT_MODE)
        }
        if any(seed.get(k) in lemmas for k in ("kanji", "kana") if seed.get(k)):
            return True

    return False


def validate_draft(draft: dict[str, Any], seeds: dict[str, dict[str, Any]]) -> list[str]:
    """对单条草稿执行硬校验，返回错误列表（空列表表示通过）。"""
    errors: list[str] = []
    lock_id = draft.get("lock_id", "")
    seed = seeds.get(lock_id)

    if seed is None:
        errors.append(f"LOCK_ID_NOT_FOUND: 底库中不存在 lock_id={lock_id!r}")
        return errors

    seed_type = seed.get("type", "vocab")

    # 1. 只读字段防篡改校验
    if seed_type == "vocab":
        for field in ("kanji", "kana", "pitch_accent"):
            if draft.get(field) != seed.get(field):
                errors.append(
                    f"READONLY_TAMPERED:{field}: 草稿值={draft.get(field)!r}，底库只读值={seed.get(field)!r}"
                )
    elif seed_type == "grammar":
        if "pattern" in draft and draft.get("pattern") != seed.get("pattern"):
            errors.append(
                f"READONLY_TAMPERED:pattern: 草稿值={draft.get('pattern')!r}，底库只读值={seed.get('pattern')!r}"
            )

    # 2. 例句长度校验（4~80 字符）
    example_ja = draft.get("example_ja")
    if not isinstance(example_ja, str):
        errors.append("EXAMPLE_LENGTH_INVALID: example_ja 缺失或非字符串")
        example_ja_clean = ""
    else:
        example_ja_clean = example_ja.strip()
        if not (4 <= len(example_ja_clean) <= 80):
            errors.append(
                f"EXAMPLE_LENGTH_INVALID: 例句长度={len(example_ja_clean)}，要求在 4~80 字符之间"
            )

    # 3. 目标词 / match_hint 出现校验
    if example_ja_clean and not _target_present(example_ja_clean, seed):
        hint_display = seed.get("match_hint") or seed.get("kanji") or seed.get("pattern")
        errors.append(
            f"TARGET_WORD_MISSING: 例句中未检测到目标词或 match_hint({hint_display!r})"
        )

    # 4. 简体中文特有字混入检测
    if example_ja_clean:
        bad_chars: list[str] = []
        for ch in example_ja_clean:
            if ch in SIMPLIFIED_CN_CHARS and ch not in bad_chars:
                bad_chars.append(ch)
        if bad_chars:
            errors.append(
                f"SIMPLIFIED_CN_CHAR_DETECTED: 日语例句混入简体中文特有字 {''.join(bad_chars)}"
            )

    # 5. consensus 语源必须带非空 anchor_source
    if draft.get("etymology_tier") == "consensus":
        anchor = str(draft.get("anchor_source", "") or "").strip()
        if not anchor:
            errors.append(
                "CONSENSUS_MISSING_ANCHOR: etymology_tier='consensus' 时必须提供非空 anchor_source"
            )

    return errors


def run_qa_pipeline(
    input_path: Path | None = None,
) -> dict[str, list[dict[str, Any]]]:
    seeds = load_seeds()
    src = input_path or (QUEUES_DIR / "raw_draft_test.jsonl")
    drafts = read_jsonl(src)

    passed_lint: list[dict[str, Any]] = []
    dispute: list[dict[str, Any]] = []
    quarantined: list[dict[str, Any]] = []

    for draft in drafts:
        item = dict(draft)
        errors = validate_draft(item, seeds)
        retry_count = int(item.get("retry_count", 0) or 0)
        item["retry_count"] = retry_count
        item["lint_errors"] = errors

        if not errors:
            item["qa_status"] = "lint_passed"
            passed_lint.append(item)
        elif retry_count >= 3:
            item["qa_status"] = "quarantined_max_retry"
            quarantined.append(item)
        else:
            item["qa_status"] = "dispute_pending"
            dispute.append(item)

    write_jsonl(QUEUES_DIR / "passed_lint.jsonl", passed_lint)
    write_jsonl(QUEUES_DIR / "dispute.jsonl", dispute)
    write_jsonl(QUEUES_DIR / "quarantined.jsonl", quarantined)

    return {
        "passed_lint": passed_lint,
        "dispute": dispute,
        "quarantined": quarantined,
    }


def main() -> int:
    result = run_qa_pipeline()
    sudachi_state = "已挂载 SudachiPy" if _SUDACHI_TOKENIZER is not None else "纯标准库模式"
    print(f"[qa_check] 运行完成（{sudachi_state}）")
    print(
        f"  passed_lint = {len(result['passed_lint'])} "
        f"({[x['draft_id'] for x in result['passed_lint']]})"
    )
    print(
        f"  dispute     = {len(result['dispute'])} "
        f"({[x['draft_id'] for x in result['dispute']]})"
    )
    print(
        f"  quarantined = {len(result['quarantined'])} "
        f"({[x['draft_id'] for x in result['quarantined']]})"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
