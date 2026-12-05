#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""分析 GLB 的连通岛分布：找出哪些碎片是"手/前臂"这类完整部件。

对 AI 图生 3D 的碎片拼图模型，判断某个身体部位是否恰好由完整岛构成——
如果手部是少数几个连成片的岛，就可以只取这一小块单独做蒙皮，
彻底绕开"跨岛撕裂"问题。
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


def main(path_str):
    gltf, bin_chunk = read_glb(Path(path_str))
    for mesh in gltf.get("meshes", []):
        for prim in mesh["primitives"]:
            attrs = prim["attributes"]
            pos = read_accessor(gltf, bin_chunk, attrs["POSITION"]).astype(np.float64)
            n = pos.shape[0]
            bbox = pos.max(axis=0) - pos.min(axis=0)
            print(f"顶点 {n:,}  bbox {np.round(pos.min(axis=0),3)} .. {np.round(pos.max(axis=0),3)}"
                  f"  尺寸 {np.round(bbox,3)}")

            idx = read_accessor(gltf, bin_chunk, prim["indices"]).ravel()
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

            roots = np.array([find(i) for i in range(n)])
            uniq, inv, cnt = np.unique(roots, return_inverse=True, return_counts=True)
            order = np.argsort(-cnt)
            print(f"连通岛 {len(uniq):,}")
            print("\n最大 15 个岛（按顶点数）：")
            print(f"{'#':>3} {'顶点数':>8} {'占比':>7}  中心(x,y,z)                 尺寸")
            for rank, oi in enumerate(order[:15]):
                sel = inv == oi
                p = pos[sel]
                c = (p.min(axis=0) + p.max(axis=0)) / 2
                s = p.max(axis=0) - p.min(axis=0)
                print(f"{rank+1:>3} {cnt[oi]:>8,} {cnt[oi]/n*100:>6.2f}%  "
                      f"({c[0]:>7.3f},{c[1]:>7.3f},{c[2]:>7.3f})  {np.round(s,3)}")

            # 高度分层：按 y 把顶点切成 5 段，看每段的岛数量与完整性
            ymin, ymax = pos[:, 1].min(), pos[:, 1].max()
            print(f"\n按高度分层（y {ymin:.2f}..{ymax:.2f}）：")
            for k in range(5):
                lo = ymin + (ymax - ymin) * k / 5
                hi = ymin + (ymax - ymin) * (k + 1) / 5
                m = (pos[:, 1] >= lo) & (pos[:, 1] < hi)
                if m.sum() == 0:
                    continue
                sub = np.unique(roots[m])
                big = max((cnt[uniq == r].sum() for r in sub), default=0)
                print(f"  y {lo:>6.2f}~{hi:>6.2f}  顶点 {m.sum():>8,}  岛 {len(sub):>5}  "
                      f"最大岛占比 {big/m.sum()*100:>5.1f}%")


if __name__ == "__main__":
    main(sys.argv[1])
