#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""把 V2Fun 网页版生成的 GLB（8K 贴图）压成游戏里能直接加载的版本。

几何保持原样（hero 件细节不能丢），只重采样贴图：
baseColor -> base_side，metallicRoughness -> other_side。
源文件留在 source-models/ 作为生成记录，输出到 assembly/public/models/。

用法:
  python scripts/prep-v2fun.py            # 处理清单里全部已存在的源文件
  python scripts/prep-v2fun.py radio-1972 # 只处理指定件
"""
import io
import json
import struct
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC_DIR = ROOT / "source-models" / "v2fun-web-2026-12-04"
DST_DIR = ROOT / "assembly" / "public" / "models"

# (源文件名, baseColor 上限, 其余贴图上限)
JOBS = [
    ("radio-1972.glb", 2048, 1024),
    ("shoes-his-2011.glb", 2048, 1024),
    ("wooden-box-1968.glb", 2048, 1024),
    ("key-brass-1975.glb", 1024, 512),
    ("watch-his-2011.glb", 1024, 512),
    ("wall-clock-1989.glb", 2048, 1024),
    ("glasses-read-1996.glb", 1024, 512),
    ("lamp-oil-1955.glb", 2048, 1024),
    ("mug-award-1978.glb", 1024, 512),
    ("suitcase-1972.glb", 2048, 1024),
    ("medal-1983.glb", 1024, 512),
    ("thimble-1965.glb", 1024, 512),
    ("shirt-his-2003.glb", 1024, 512),
]


def read_glb(path: Path):
    raw = path.read_bytes()
    magic, version, total = struct.unpack("<III", raw[:12])
    assert magic == 0x46546C67 and version == 2, "not a glTF binary"
    off = 12
    json_chunk, bin_chunk = None, b""
    while off < total:
        clen, ctype = struct.unpack("<II", raw[off:off + 8])
        body = raw[off + 8:off + 8 + clen]
        if ctype == 0x4E4F534A:
            json_chunk = json.loads(body.decode("utf-8"))
        elif ctype == 0x004E4942:
            bin_chunk = body
        off += 8 + clen
    return json_chunk, bin_chunk


def write_glb(path: Path, gltf: dict, bin_chunk: bytes):
    body = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    body += b" " * ((4 - len(body) % 4) % 4)
    bin_chunk = bin_chunk + b"\0" * ((4 - len(bin_chunk) % 4) % 4)
    total = 12 + 8 + len(body) + 8 + len(bin_chunk)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total))
        f.write(struct.pack("<II", len(body), 0x4E4F534A))
        f.write(body)
        f.write(struct.pack("<II", len(bin_chunk), 0x004E4942))
        f.write(bin_chunk)


def base_texture_views(gltf: dict) -> set:
    """收集所有材质里作为 baseColorTexture 使用的 image index。"""
    idx = set()
    for mat in gltf.get("materials") or []:
        pbr = mat.get("pbrMetallicRoughness", {})
        for key in ("baseColorTexture",):
            tex = pbr.get(key)
            if tex is None:
                continue
            tex_def = (gltf.get("textures") or [])[tex["index"]]
            src = tex_def.get("source")
            if src is not None:
                idx.add(src)
    return idx


def process(name: str, base_side: int, other_side: int):
    src = SRC_DIR / name
    dst = DST_DIR / name
    if not src.exists():
        print(f"skip {name} (源文件不存在)")
        return
    gltf, bin_chunk = read_glb(src)
    views = gltf.get("bufferViews", [])
    images = gltf.get("images", [])
    base_idx = base_texture_views(gltf)
    base_views = {images[i].get("bufferView") for i in base_idx}

    before = src.stat().st_size / 1e6
    print(f"\n{name}: 源 {before:.2f} MB, 贴图 {len(images)} 张")

    new_bin = bytearray()
    new_views = []
    for idx, bv in enumerate(views):
        data = bin_chunk[bv["byteOffset"]: bv["byteOffset"] + bv["byteLength"]]
        owner = next((im for im in images if im.get("bufferView") == idx), None)
        if owner is not None:
            img = Image.open(io.BytesIO(data))
            limit = base_side if idx in base_views else other_side
            w0, h0 = img.size
            scale = min(1.0, limit / max(img.size))
            if scale < 1.0:
                size = (max(1, round(img.width * scale)), max(1, round(img.height * scale)))
                img = img.resize(size, Image.LANCZOS)
            if img.mode not in ("RGB", "RGBA"):
                img = img.convert("RGB")
            out = io.BytesIO()
            img.save(out, format="JPEG", quality=88, optimize=True)
            data = out.getvalue()
            owner["mimeType"] = "image/jpeg"
            print(f"  贴图 #{idx}: {w0}x{h0} -> {img.width}x{img.height}, {len(data)/1e6:.2f} MB")
        while len(new_bin) % 4:
            new_bin.append(0)
        entry = {"buffer": 0, "byteOffset": len(new_bin), "byteLength": len(data)}
        for k in ("target", "byteStride"):
            if k in bv:
                entry[k] = bv[k]
        new_views.append(entry)
        new_bin += data

    gltf["bufferViews"] = new_views
    gltf["buffers"] = [{"byteLength": len(new_bin)}]
    write_glb(dst, gltf, bytes(new_bin))
    after = dst.stat().st_size / 1e6
    print(f"  -> {dst.name}  {after:.2f} MB  (省 {before - after:.2f} MB, {after/before*100:.0f}%)")


def main():
    want = sys.argv[1:]
    DST_DIR.mkdir(parents=True, exist_ok=True)
    for name, bs, os_ in JOBS:
        if want and not any(w in name for w in want):
            continue
        process(name, bs, os_)


if __name__ == "__main__":
    main()
