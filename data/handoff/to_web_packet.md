# 日语学习词库盲审仲裁交接包

- **batch_id**: `smoke_batch_01`
- **待仲裁条数**: `2`

## 盲审仲裁规则（请严格遵守）

1. **只读底库锚点严禁修改**：每条记录附带的 `只读底库锚点`（尤其是 `kanji`、`kana`、`pitch_accent`、`pattern`）属于锁定硬事实，**绝对禁止**在裁决中改动。
2. **三种裁决动作**：
   - `ACCEPT`：确认原草稿无误（注意：回流脚本仍会重新执行本地硬校验，若存在简体字、假名篡改或漏目标词等硬伤，ACCEPT 会被拦截）。
   - `REWRITE`：改写自然、地道、不含简体中文特有字且包含目标词/match_hint 的日语例句 `revised_example_ja` 及其简体中文翻译 `revised_example_zh`（回流脚本会自动用只读底库覆写假名/声调等锁定字段）。
   - `DROP`：无法修复或建议废弃，直接移入隔离区。
3. **严格 JSON 输出约束**：请只返回一个合法的 JSON 对象（可包裹在 ```json 代码块中），字段结构必须完全匹配下方模板：

```json
{
  "batch_id": "smoke_batch_01",
  "verdicts": [
    {
      "draft_id": "...",
      "lock_id": "...",
      "decision": "ACCEPT|REWRITE|DROP",
      "revised_example_ja": "...",
      "revised_example_zh": "...",
      "reason": "..."
    }
  ]
}
```

---

## 待仲裁存疑条目清单

### 条目 1：`bad_0001`（lock_id: `w_0006`）

#### 1. 只读底库锚点（严禁修改）
```json
{
  "id": "w_0006",
  "type": "vocab",
  "level": "N3",
  "kanji": "確認",
  "kana": "かくにん",
  "pos": "noun_suru",
  "pitch_accent": 0,
  "pitch_source": "demo_seed",
  "meaning_zh": "确认；核实",
  "word_layer": "kango",
  "match_hint": "確認",
  "tags": [],
  "status": "active"
}
```

#### 2. 原草稿内容
```json
{
  "draft_id": "bad_0001",
  "lock_id": "w_0006",
  "type": "vocab",
  "kanji": "確認",
  "kana": "かくにん",
  "pitch_accent": 0,
  "example_ja": "朝、电车で学校へ行って、発音と认める条件を确认する。",
  "example_zh": "（投毒1：混入简体字 电/车/认/确）",
  "etymology_tier": "unknown",
  "anchor_source": "",
  "retry_count": 1,
  "lint_errors": [
    "TARGET_WORD_MISSING: 例句中未检测到目标词或 match_hint('確認')",
    "SIMPLIFIED_CN_CHAR_DETECTED: 日语例句混入简体中文特有字 电车认确"
  ],
  "qa_status": "dispute_pending"
}
```

#### 3. 本地硬校验报错列表（`lint_errors`）
- `TARGET_WORD_MISSING: 例句中未检测到目标词或 match_hint('確認')`
- `SIMPLIFIED_CN_CHAR_DETECTED: 日语例句混入简体中文特有字 电车认确`

### 条目 2：`bad_0002`（lock_id: `w_0001`）

#### 1. 只读底库锚点（严禁修改）
```json
{
  "id": "w_0001",
  "type": "vocab",
  "level": "N5",
  "kanji": "食べる",
  "kana": "たべる",
  "pos": "verb_ichidan",
  "pitch_accent": 2,
  "pitch_source": "demo_seed",
  "meaning_zh": "吃；进食",
  "word_layer": "wago",
  "match_hint": "食べ",
  "tags": [],
  "status": "active"
}
```

#### 2. 原草稿内容
```json
{
  "draft_id": "bad_0002",
  "lock_id": "w_0001",
  "type": "vocab",
  "kanji": "食べる",
  "kana": "くべる",
  "pitch_accent": 2,
  "example_ja": "今日はパンを買った。",
  "example_zh": "（投毒2：偷改只读假名+漏目标词）",
  "etymology_tier": "unknown",
  "anchor_source": "",
  "retry_count": 1,
  "lint_errors": [
    "READONLY_TAMPERED:kana: 草稿值='くべる'，底库只读值='たべる'",
    "TARGET_WORD_MISSING: 例句中未检测到目标词或 match_hint('食べ')"
  ],
  "qa_status": "dispute_pending"
}
```

#### 3. 本地硬校验报错列表（`lint_errors`）
- `READONLY_TAMPERED:kana: 草稿值='くべる'，底库只读值='たべる'`
- `TARGET_WORD_MISSING: 例句中未检测到目标词或 match_hint('食べ')`
