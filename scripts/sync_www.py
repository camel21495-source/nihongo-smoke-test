#!/usr/bin/env python3
"""运行时目录瘦身脚本：重建 www/ 并仅复制 App 运行所需的静态文件。"""

from __future__ import annotations

import shutil
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
WWW_DIR = ROOT_DIR / "www"

# 严格白名单：仅复制运行时所需的静态文件，严禁混入 raw/queues/handoff/scripts/docs/.github
RUNTIME_FILES = [
    "index.html",
    "app.js",
    "style.css",
    "manifest.webmanifest",
    "sw.js",  # Tauri 端会自动跳过注册，保留仅用于纯浏览器直接部署 www/ 时的离线支持
    "data/processed/pack_v1.0.0.json",
    "data/processed/pack_v1.0.1.json",
    "data/processed/manifest.json",
]

FORBIDDEN_DIRS = [
    "scripts",
    "data/raw",
    "data/queues",
    "data/handoff",
    "docs",
    ".github",
]

POISON_MARKERS = [
    "bad_0003",
    "江户时代武士用刀劈开",
]


def sync_www() -> list[str]:
    if WWW_DIR.exists():
        shutil.rmtree(WWW_DIR)
    WWW_DIR.mkdir(parents=True, exist_ok=True)

    copied: list[str] = []
    for rel in RUNTIME_FILES:
        src = ROOT_DIR / rel
        if not src.exists():
            raise FileNotFoundError(
                f"缺少运行时必需文件: {rel}（请先运行阶段 B 打包脚本 scripts/build_pack.py）"
            )
        dst = WWW_DIR / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
        copied.append(rel)

    # 安全红线校验 1：确认敏感/开发目录未被复制
    for forbidden in FORBIDDEN_DIRS:
        if (WWW_DIR / forbidden).exists():
            raise RuntimeError(f"安全校验失败：www/ 中出现了禁止目录 {forbidden}")

    # 安全红线校验 2：扫描 www/ 内所有文本文件，确认不含 bad_0003 伪语源文本
    for path in WWW_DIR.rglob("*"):
        if path.is_file():
            content = path.read_text(encoding="utf-8", errors="ignore")
            for marker in POISON_MARKERS:
                if marker in content:
                    raise RuntimeError(
                        f"安全校验失败：{path.relative_to(ROOT_DIR)} 中检测到禁止投毒文本 {marker!r}"
                    )

    return copied


def main() -> int:
    # 英文版 Windows Runner 默认控制台编码可能为 cp1252，强制切为 UTF-8 避免中文输出报错
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    copied = sync_www()
    print(f"[sync_www] 已重建 www/，共复制 {len(copied)} 个运行时文件：")
    for rel in copied:
        print(f"  - {rel}")
    print("[sync_www] 安全校验通过：无禁止目录，且未检出 bad_0003 伪语源文本。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
