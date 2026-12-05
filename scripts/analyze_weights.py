#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""诊断带骨骼 GLB 的蒙皮权重质量：定位"绑骨后模型扭曲"的根因。

检查四件事：
  1. 拓扑是否破碎（连通岛数量）—— AI 生成的 mesh 常是多片碎壳，碎片之间没有共同边，
     蒙皮只能在片内插值，跨片就会撕裂
  2. 权重是否归一（每个顶点的 4 个 slot 之和是否为 1）
  3. 有多少顶点完全没有权重（这些顶点不会随骨骼运动 → 撕裂/漂浮）
  4. 权重集中度（主权重平均占比），以及骨骼使用分布（是否有骨骼完全没被用到）
"""
import json
import struct
import sys
from collections import Counter
from pathlib import Path

import numpy as np

COMP = {5120: np.int8, 5121: np.uint8, 5122: np.int16,
        5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NCOMP = {5120: 1, 5121: 1, 5122: 1, 5123: 1, 5125: 1, 5126: 1}


def read_glb(path: Path):
    raw = path.read_bytes()
    magic, version, total = struct.unpack("<III", raw[:12])
    assert magic == 0x46546C67, "not a glTF binary"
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


def accessor_array(gltf, bin_chunk, idx):
    acc = gltf["accessors"][idx]
    bv = gltf["bufferViews"][acc["bufferView"]]
    start = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    n = acc["count"]
    # 分量数由 accessor.type 决定；componentType 只说明标量类型（FLOAT 也可能是 VEC3/VEC4/MAT4）
    ncomp = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4,
             "MAT2": 4, "MAT3": 9, "MAT4": 16}.get(acc.get("type"), NCOMP[acc["componentType"]])
    dt = np.dtype(COMP[acc["componentType"]])
    stride = bv.get("byteStride") or (dt.itemsize * ncomp)
    if stride == dt.itemsize * ncomp:
        arr = np.frombuffer(bin_chunk, dtype=dt, count=n * ncomp, offset=start).reshape(n, ncomp)
    else:
        raw = np.frombuffer(bin_chunk, dtype=np.uint8, count=stride * n, offset=start)
        raw = raw.reshape(n, stride)[:, : dt.itemsize * ncomp]
        arr = np.frombuffer(raw.tobytes(), dtype=dt).reshape(n, ncomp)
    return arr


def count_islands(indices, nverts):
    """并查集统计连通岛数量——碎片化的直接证据。"""
    parent = list(range(nverts))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for i in range(0, len(indices), 3):
        a, b, c = indices[i], indices[i + 1], indices[i + 2]
        ra, rb, rc = find(a), find(b), find(c)
        if ra != rb:
            parent[ra] = rb
        if rb != rc:
            parent[rb] = rc
    roots = {find(i) for i in range(nverts) if indices.__contains__(i)}
    return len(roots)


def main(path_str):
    path = Path(path_str)
    gltf, bin_chunk = read_glb(path)
    print(f"文件 {path.name}  {path.stat().st_size/1e6:.1f} MB")
    print(f"meshes={len(gltf.get('meshes', []))}  nodes={len(gltf.get('nodes', []))}  "
          f"skins={len(gltf.get('skins', []))}  animations={len(gltf.get('animations', []))}")

    for skin in gltf.get("skins", []):
        print(f"  skin: joints={len(skin.get('joints', []))}  "
              f"skeleton={skin.get('skeleton')}  name={skin.get('name')}")

    total_tris = 0
    for mi, mesh in enumerate(gltf.get("meshes", [])):
        for pi, prim in enumerate(mesh["primitives"]):
            attrs = prim.get("attributes", {})
            vcount = gltf["accessors"][attrs["POSITION"]]["count"]
            has_skin = "JOINTS_0" in attrs and "WEIGHTS_0" in attrs
            print(f"\n[mesh {mi}.{pi}] 顶点 {vcount:,}  蒙皮属性: {'有' if has_skin else '无'}"
                  f"  材质 {prim.get('material')}")
            if not has_skin:
                continue

            joints = accessor_array(gltf, bin_chunk, attrs["JOINTS_0"]).astype(np.int64)
            weights = accessor_array(gltf, bin_chunk, attrs["WEIGHTS_0"]).astype(np.float64)

            wsum = weights.sum(axis=1)
            zero = int((wsum <= 1e-6).sum())
            bad_sum = int((np.abs(wsum - 1.0) > 0.02).sum())
            dominant = weights.max(axis=1)
            nz = weights[weights > 0]

            print(f"  权重和: min={wsum.min():.4f} max={wsum.max():.4f} mean={wsum.mean():.4f}")
            print(f"  零权重顶点: {zero:,} ({zero/vcount*100:.2f}%)   "
                  f"权重和偏离1超2%的顶点: {bad_sum:,} ({bad_sum/vcount*100:.2f}%)")
            print(f"  主权重(最大slot)均值: {dominant.mean():.3f}  "
                  f"中位: {np.median(dominant):.3f}  >0.9的硬绑定顶点: "
                  f"{int((dominant > 0.9).sum()):,} ({(dominant>0.9).mean()*100:.1f}%)")
            print(f"  非零权重条目数: {len(nz):,}  平均每顶点 "
                  f"{len(nz)/vcount:.2f} 个")
            used = Counter(joints[weights > 0].ravel().tolist())
            print(f"  被使用的骨骼数: {len(used)} / 关节总数")
            print(f"  骨骼使用分布 top12: {used.most_common(12)}")

            # 拓扑碎片化：每个 primitive 的连通岛
            if prim.get("indices") is not None:
                idx = accessor_array(gltf, bin_chunk, prim["indices"]).ravel()
                total_tris += len(idx) // 3
                # 只统计被索引引用的顶点
                used_v = np.unique(idx)
                remap = -np.ones(vcount, dtype=np.int64)
                remap[used_v] = np.arange(len(used_v))
                sub = remap[idx]
                n = len(used_v)
                parent = list(range(n))

                def find(a):
                    while parent[a] != a:
                        parent[a] = parent[parent[a]]
                        a = parent[a]
                    return a

                t = sub.reshape(-1, 3)
                for a, b, c in t:
                    ra, rb, rc = find(a), find(b), find(c)
                    if ra != rb:
                        parent[ra] = rb
                    if rb != rc:
                        parent[rb] = rc
                roots = {find(i) for i in range(n)}
                big = Counter(find(i) for i in range(n))
                print(f"  拓扑: 三角面 {len(idx)//3:,}  连通岛 {len(roots):,}  "
                      f"最大岛占 {big.most_common(1)[0][1]/n*100:.1f}%  "
                      f"(孤立顶点 {int((np.array(list(big.values()))==1).sum()):,})")

    print(f"\n合计三角面 {total_tris:,}")


if __name__ == "__main__":
    main(sys.argv[1])
