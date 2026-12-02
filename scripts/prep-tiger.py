#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""把 V2Fun 生成的布老虎 GLB（48MB / 8K 贴图）压成游戏里能直接加载的版本。

几何保持原样（这是主角级道具，细节不能丢），只重采样贴图：
baseColor -> 2048，其余 -> 1024。输出到 assembly/public/models/。
源文件留在 source-models/ 作为生成记录。
"""
import io
import json
import struct
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "source-models" / "cloth-tiger.glb"
DST = ROOT / "assembly" / "public" / "models" / "cloth-tiger.glb"
MAX_SIDE = {"base": 2048, "other": 1024}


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
    pad = b" " * ((4 - len(bin_chunk) % 4) % 4)
    bin_chunk = bin_chunk + pad
    total = 12 + 8 + len(body) + 8 + len(bin_chunk)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total))
        f.write(struct.pack("<II", len(body), 0x4E4F534A))
        f.write(body)
        f.write(struct.pack("<II", len(bin_chunk), 0x004E4942))
        f.write(bin_chunk)


def main():
    gltf, bin_chunk = read_glb(SRC)
    views = gltf.get("bufferViews", [])
    images = gltf.get("images", [])
    mat = (gltf.get("materials") or [{}])[0]
    pbr = mat.get("pbrMetallicRoughness", {})
    base_view = None
    if pbr.get("baseColorTexture") is not None:
        base_view = images[pbr["baseColorTexture"]["index"]].get("bufferView")
    print(f"源文件 {SRC.stat().st_size / 1e6:.1f} MB, 贴图 {len(images)} 张, baseColor bufferView={base_view}")

    # 逐段重建 BIN：几何 bufferView 原样搬，贴图重采样后搬
    new_bin = bytearray()
    new_views = []
    for idx, bv in enumerate(views):
        data = bin_chunk[bv["byteOffset"]: bv["byteOffset"] + bv["byteLength"]]
        owner = next((im for im in images if im.get("bufferView") == idx), None)
        if owner is not None:
            img = Image.open(io.BytesIO(data))
            limit = MAX_SIDE["base" if idx == base_view else "other"]
            scale = min(1.0, limit / max(img.size))
            if scale < 1.0:
                size = (max(1, round(img.width * scale)), max(1, round(img.height * scale)))
                img = img.resize(size, Image.LANCZOS)
            out = io.BytesIO()
            img.save(out, format="PNG", optimize=True)
            data = out.getvalue()
            owner["mimeType"] = "image/png"
            print(f"  贴图 #{idx}: {img.width}x{img.height} -> {len(data) / 1e6:.2f} MB")
        while len(new_bin) % 4:
            new_bin.append(0)
        new_views.append({"buffer": 0, "byteOffset": len(new_bin), "byteLength": len(data),
                          **({"target": bv["target"]} if "target" in bv else {}),
                          **({"byteStride": bv["byteStride"]} if "byteStride" in bv else {})})
        new_bin += data
    for bv, old in zip(new_views, views):
        if "byteStride" in old:
            bv["byteStride"] = old["byteStride"]
        if "target" in old:
            bv["target"] = old["target"]
    gltf["bufferViews"] = new_views
    gltf["buffers"] = [{"byteLength": len(new_bin)}]
    write_glb(DST, gltf, bytes(new_bin))
    print(f"输出 {DST}  {DST.stat().st_size / 1e6:.2f} MB")

    # 顺手核对一下面数口径
    acc = {i: a for i, a in enumerate(gltf.get("accessors", []))}
    for mesh in gltf.get("meshes", []):
        for prim in mesh["primitives"]:
            ic = prim.get("indices")
            tris = acc[ic]["count"] // 3 if ic is not None else acc[prim["attributes"]["POSITION"]]["count"] // 3
            print(f"  三角面 {tris:,}")


if __name__ == "__main__":
    sys.exit(main())
