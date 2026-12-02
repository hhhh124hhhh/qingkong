#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""把 api-jobs/*.json 里的带签名下载 URL 洗掉。

那些 URL 里内嵌 OSS AccessKeyId 与签名（一小时内有效），作为生成记录没有保留价值，
但会跟着源码一起交付。这里只替换 query 部分，asset_path / uuid / sha256 全部保留，
可核对性不受影响；不保留未脱敏副本（留一份就等于随时可能带出去）。
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
JOBS = ROOT / "api-jobs"
PAT = re.compile(r"(https://[^\"'\s]+?)\?[^\s\"']*")


def scrub(text: str):
    n = 0

    def sub(m):
        nonlocal n
        n += 1
        return m.group(1) + "?REDACTED-SIGNED-URL"

    return PAT.sub(sub, text), n


total = 0
for f in sorted(JOBS.glob("*.json")):
    if f.name.endswith(".raw.json"):
        continue
    raw = f.read_text(encoding="utf-8")
    if "x-oss-signature" not in raw and "X-Amz-Signature" not in raw and "Signature=" not in raw:
        continue
    cleaned, n = scrub(raw)
    json.loads(cleaned)  # 确认没洗坏
    f.write_text(cleaned, encoding="utf-8")
    total += n
    print(f"{f.name}: 洗掉 {n} 条签名 URL")
print("共处理", total, "处")
