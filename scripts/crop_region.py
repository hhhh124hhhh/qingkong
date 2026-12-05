#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""从带骨骼的 GLB 里裁剪出一个空间子集（保留骨骼与动画），用于单独做蒙皮/动画。

背景：AI 图生 3D 的产物是碎片拼图（全模型 3481 个连通岛），骨骼一转就跨岛撕裂。
但身体某些部位（如手+前臂）可能恰好落在少数完整岛上。把这块单独裁出来，
骨骼数量不变、动画照旧，就能在游戏里作为一个独立道具播放，
彻底避开其余碎片。

用法:
  python scripts/crop_region.py in.glb out.glb --axis x --max -0.6
  python scripts/crop_region.py in.glb out.glb --sphere 0.0,0.42,0  --radius 0.45
"""
import json
import struct
import sys
from pathlib import Path

import numpy as np

COMP = {5120: np.int8, 5121: np.uint8, 5122: np.int16,
        5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NCOMP = {5120: 1, 5121: 1, 5122: 1, 5123: 1, 5125: 1, 5126: 1}
TYPES = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT2": 4, "MAT3": 9, "MAT4": 16}


def read_glb(path: Path):
    raw = path.read_bytes()
    magic, version, total = struct.unpack("<III", raw[:12])
    assert magic == 0x46546C67
    off = 12
    gltf, bin_chunk = None, b""
    while off < total:
        clen, ctype = struct.unpack("<II", raw[off:off + 8])
        body = raw[off + 8:off + 8 + clen]
        if ctype == 0x4E4F534A:
            gltf = json.loads(body.decode("utf-8"))
        elif ctype == 0x004E4942:
            bin_chunk = body
        off += 8 + clen
    return gltf, bin_chunk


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


def read_accessor(gltf, bin_chunk, idx):
    acc = gltf["accessors"][idx]
    bv = gltf["bufferViews"][acc["bufferView"]]
    start = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    n = acc["count"]
    ncomp = TYPES.get(acc.get("type"), NCOMP[acc["componentType"]])
    dt = np.dtype(COMP[acc["componentType"]])
    stride = bv.get("byteStride") or (dt.itemsize * ncomp)
    if stride == dt.itemsize * ncomp:
        return np.frombuffer(bin_chunk, dtype=dt, count=n * ncomp, offset=start).reshape(n, ncomp)
    raw = np.frombuffer(bin_chunk, dtype=np.uint8, count=stride * n, offset=start)
    raw = raw.reshape(n, stride)[:, : dt.itemsize * ncomp]
    return np.frombuffer(raw.tobytes(), dtype=dt).reshape(n, ncomp)


def count_islands(idx, n):
    parent = list(range(n))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    t = idx.reshape(-1, 3)
    for a, b, c in t:
        ra, rb, rc = find(a), find(b), find(c)
        if ra != rb:
            parent[ra] = rb
        if rb != rc:
            parent[rb] = rc
    return len({find(i) for i in range(n)})


def main():
    args = sys.argv[1:]
    pos_args = [a for a in args if not a.startswith("--")]
    src, dst = Path(pos_args[0]), Path(pos_args[1])
    axis = "x"
    thr = -0.6
    sphere = None
    radius = 0.45
    for a in args:
        if a.startswith("--axis"):
            axis = a.split("=")[1] if "=" in a else axis
        if a.startswith("--max"):
            thr = float(a.split("=")[1]) if "=" in a else thr
        if a.startswith("--min"):
            thr = float(a.split("=")[1]) if "=" in a else thr
        if a.startswith("--sphere"):
            sphere = np.array([float(v) for v in a.split("=")[1].split(",")])
        if a.startswith("--radius"):
            radius = float(a.split("=")[1]) if "=" in a else radius

    gltf, bin_chunk = read_glb(src)
    print(f"输入 {src.name} {src.stat().st_size/1e6:.1f} MB  "
          f"skins={len(gltf.get('skins', []))} animations={len(gltf.get('animations', []))}")

    new_bin = bytearray()
    new_views = []
    new_accessors = []
    view_cache = {}

    def put_view(data, ctype, ncomp, target=None):
        key = (data, ctype, ncomp)
        if key in view_cache:
            return view_cache[key]
        while len(new_bin) % 4:
            new_bin.append(0)
        entry = {"buffer": 0, "byteOffset": len(new_bin), "byteLength": len(data)}
        if target is not None:
            entry["target"] = target
        new_views.append(entry)
        new_bin.extend(data)
        idx = len(new_views) - 1
        view_cache[key] = idx
        return idx

    def add_accessor(acc):
        new_accessors.append(acc)
        return len(new_accessors) - 1

    for mesh in gltf.get("meshes", []):
        for prim in mesh["primitives"]:
            attrs = prim["attributes"]
            pos = read_accessor(gltf, bin_chunk, attrs["POSITION"]).astype(np.float64)
            n = pos.shape[0]
            if sphere is not None:
                d = np.linalg.norm(pos - sphere, axis=1)
                keep = d <= radius
            else:
                ai = {"x": 0, "y": 1, "z": 2}[axis]
                keep = pos[:, ai] <= thr
            kept = np.where(keep)[0]
            print(f"  顶点 {n:,} -> 保留 {len(kept):,} ({len(kept)/n*100:.1f}%)")
            if len(kept) < 50:
                print("  保留太少，放弃")
                return

            remap = -np.ones(n, dtype=np.int64)
            remap[kept] = np.arange(len(kept))

            tri = read_accessor(gltf, bin_chunk, prim["indices"]).ravel().reshape(-1, 3)
            ok = keep[tri].all(axis=1)
            tri2 = remap[tri[ok]]
            # 去掉退化的三角形
            good = (tri2[:, 0] != tri2[:, 1]) & (tri2[:, 1] != tri2[:, 2]) & (tri2[:, 0] != tri2[:, 2])
            tri2 = tri2[good]
            print(f"  三角面 {len(tri):,} -> 保留 {len(tri2):,}")

            new_prim = {"attributes": {}, "indices": None}
            for name, ai_ in attrs.items():
                arr = read_accessor(gltf, bin_chunk, ai_)
                sub = arr[kept]
                old_acc = gltf["accessors"][ai_]
                ct = old_acc["componentType"]
                atype = old_acc.get("type", "SCALAR")
                ncomp = TYPES.get(atype, NCOMP[ct])
                dt = np.dtype(COMP[ct])
                data = sub.astype(dt).tobytes()
                vi = put_view(data, ct, ncomp)
                acc = {"bufferView": vi, "componentType": ct, "count": len(sub)}
                if atype != "SCALAR":
                    acc["type"] = atype
                if old_acc.get("normalized"):
                    acc["normalized"] = True
                if name == "POSITION":
                    acc["min"] = [float(v) for v in sub.min(axis=0)]
                    acc["max"] = [float(v) for v in sub.max(axis=0)]
                new_prim["attributes"][name] = add_accessor(acc)

            idx_dt = np.dtype(np.uint32)
            iv = put_view(tri2.astype(idx_dt).reshape(-1).tobytes(), 5125, 1, target=34963)
            new_prim["indices"] = add_accessor({"bufferView": iv, "componentType": 5125,
                                                "count": int(tri2.size), "type": "SCALAR"})
            if "material" in prim:
                new_prim["material"] = prim["material"]
            if "mode" in prim:
                new_prim["mode"] = prim["mode"]
            prim.clear()
            prim.update(new_prim)

    # 嵌入贴图：bufferView 是原始字节，整体拷贝并重映射
    for img in gltf.get("images", []):
        if "bufferView" in img:
            old = gltf["bufferViews"][img["bufferView"]]
            start = old.get("byteOffset", 0)
            data = bytes(bin_chunk[start:start + old["byteLength"]])
            img["bufferView"] = put_view(data, 5121, 1)

    # 蒙皮逆绑定矩阵：旧 accessor 指向旧 bufferView，必须重建
    for skin in gltf.get("skins", []):
        ibm = skin.get("inverseBindMatrices")
        if ibm is None:
            continue
        arr = read_accessor(gltf, bin_chunk, ibm)
        data = arr.astype(np.float32).tobytes()
        vi = put_view(data, 5126, 16)
        skin["inverseBindMatrices"] = add_accessor(
            {"bufferView": vi, "componentType": 5126, "count": int(arr.shape[0]), "type": "MAT4"})

    # 动画采样器引用全部旧 accessor；程序化姿态路线用不到动画，整体丢弃
    if gltf.pop("animations", None) is not None:
        print("  动画已丢弃（裁切件由程序化姿态驱动）")

    gltf["bufferViews"] = new_views
    gltf["accessors"] = new_accessors
    gltf["buffers"] = [{"byteLength": len(new_bin)}]
    write_glb(dst, gltf, bytes(new_bin))
    print(f"输出 {dst} {dst.stat().st_size/1e6:.1f} MB  accessors={len(new_accessors)} views={len(new_views)}")


if __name__ == "__main__":
    main()
