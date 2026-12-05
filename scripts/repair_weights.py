#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""离线修复 V2Fun 自动蒙皮的权重。

背景：V2Fun 的自动绑骨假设模型是连续闭合表面，而 AI 图生 3D 产出的是碎片拼图
（实测 3481 个连通岛）。实测后果：
  - 12.33% 顶点零权重  → 弯曲时留在原地，被拉成布条
  - 98.61% 顶点权重和 ≠ 1 → 形变时整体收缩/位移
  - 平均每顶点仅 0.88 个非零权重 → 几乎全是硬绑定，关节处撕裂

修法（距离权重蒙皮，逐顶点计算，不依赖拓扑连通性）：
  1. 取每根骨骼关节在世界空间的实际位置（由 inverseBindMatrix 反解）
  2. 每个顶点对最近 K 根骨骼按 1/d^p 计算权重
  3. 归一化到 1，并保证至少有一根骨骼（零权重顶点也���被分配）
  4. 保留原有关节索引集合，避免写出越界引用

用法: python scripts/repair_weights.py <in.glb> <out.glb> [--power 4] [--k 4]
"""
import json
import struct
import sys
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
    ncomp = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT2": 4, "MAT3": 9, "MAT4": 16}.get(
        acc.get("type"), NCOMP[acc["componentType"]])
    dt = np.dtype(COMP[acc["componentType"]])
    stride = bv.get("byteStride") or (dt.itemsize * ncomp)
    if stride == dt.itemsize * ncomp:
        return np.frombuffer(bin_chunk, dtype=dt, count=n * ncomp, offset=start).reshape(n, ncomp)
    raw = np.frombuffer(bin_chunk, dtype=np.uint8, count=stride * n, offset=start)
    raw = raw.reshape(n, stride)[:, : dt.itemsize * ncomp]
    return np.frombuffer(raw.tobytes(), dtype=dt).reshape(n, ncomp)


def joint_world_positions(gltf, skin):
    """由 inverseBindMatrices 反解每根关节在世界空间的位置。"""
    ibm_acc = skin.get("inverseBindMatrices")
    if ibm_acc is None:
        raise SystemExit("skin 没有 inverseBindMatrices，无法计算关节位置")
    ibms = read_accessor(gltf, BIN, ibm_acc).astype(np.float64)
    ibms = ibms.reshape(-1, 4, 4)
    positions = []
    for m in ibms:
        inv = np.linalg.inv(m)
        positions.append(inv[:3, 3])
    return np.asarray(positions)


BIN = None


def main():
    global BIN
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    power = 8.0
    k = 4
    mode = "smooth"      # smooth | distance
    smooth_iters = 3
    smooth_lambda = 0.6
    for a in sys.argv[1:]:
        if a.startswith("--power="):
            power = float(a.split("=")[1])
        if a.startswith("--k="):
            k = int(a.split("=")[1])
        if a.startswith("--mode="):
            mode = a.split("=")[1]
        if a.startswith("--iters="):
            smooth_iters = int(a.split("=")[1])
        if a.startswith("--lambda="):
            smooth_lambda = float(a.split("=")[1])
    if len(args) < 2:
        raise SystemExit("用法: python repair_weights.py <in.glb> <out.glb> "
                         "[--mode=smooth|distance] [--iters=3] [--lambda=0.6]")

    src, dst = Path(args[0]), Path(args[1])
    gltf, BIN = read_glb(src)
    print(f"输入 {src.name}  {src.stat().st_size/1e6:.1f} MB")

    skins = gltf.get("skins") or []
    if not skins:
        raise SystemExit("没有 skin，跳过")
    skin = skins[0]
    jpos = joint_world_positions(gltf, skin)
    nj = len(jpos)
    print(f"骨骼 {nj} 根")

    # 需要重写的 bufferView：WEIGHTS_0 / JOINTS_0
    replace_views = {}   # view_index -> (bytes, comp_type, ncomp)
    for mesh in gltf.get("meshes", []):
        for prim in mesh["primitives"]:
            attrs = prim.get("attributes", {})
            if "JOINTS_0" not in attrs or "WEIGHTS_0" not in attrs:
                continue
            jv = gltf["accessors"][attrs["JOINTS_0"]]["bufferView"]
            wv = gltf["accessors"][attrs["WEIGHTS_0"]]["bufferView"]
            pos = read_accessor(gltf, BIN, attrs["POSITION"]).astype(np.float64)
            n = pos.shape[0]

            old_j = read_accessor(gltf, BIN, attrs["JOINTS_0"]).astype(np.int64)
            old_w = read_accessor(gltf, BIN, attrs["WEIGHTS_0"]).astype(np.float64)

            if mode == "smooth":
                # 保留 V2Fun 的骨骼语义（手还是归手骨），只消除邻域权重跳变：
                # 把权重摊成 N x J 稠密矩阵，在三角形邻接上做拉普拉斯平滑，再归一化取 top-k。
                njoint = nj
                dense = np.zeros((n, njoint), dtype=np.float32)
                rows = np.repeat(np.arange(n), old_w.shape[1])
                cols = old_j.ravel()
                vals = old_w.ravel().astype(np.float32)
                np.add.at(dense, (rows, cols), vals)

                tri = read_accessor(gltf, BIN, prim["indices"]).ravel().reshape(-1, 3)
                src = np.concatenate([tri[:, 0], tri[:, 1], tri[:, 2]])
                dstv = np.concatenate([tri[:, 1], tri[:, 2], tri[:, 0]])
                deg = np.bincount(src, minlength=n).astype(np.float32)
                deg[deg == 0] = 1.0

                for _ in range(smooth_iters):
                    acc = np.zeros_like(dense)
                    for j in range(njoint):
                        col = dense[:, j]
                        np.add.at(acc[:, j], src, col[dstv])
                    acc /= deg[:, None]
                    dense = (1 - smooth_lambda) * dense + smooth_lambda * acc

                dense = np.maximum(dense, 0.0)
                s = dense.sum(axis=1, keepdims=True)
                s[s <= 0] = 1.0
                dense /= s
                kk = min(k, njoint)
                part = np.argpartition(-dense, kk - 1, axis=1)[:, :kk]
                pw = np.take_along_axis(dense, part, axis=1)
                pj = part
                order = np.argsort(-pw, axis=1)
                pw = np.take_along_axis(pw, order, axis=1)
                pj = np.take_along_axis(pj, order, axis=1)
                new_w = np.zeros((n, 4), dtype=np.float32)
                new_j = np.zeros((n, 4), dtype=np.uint16)
                new_w[:, :kk] = pw.astype(np.float32)
                new_j[:, :kk] = pj.astype(np.uint16)
            else:
                # 只在"原本有骨骼影响"的关节集合里选，避免引入没被授权的骨骼
                used = np.unique(old_j[old_w > 0])
                if used.size == 0:
                    used = np.arange(nj)
                cand = jpos[used]

                d = np.linalg.norm(pos[:, None, :] - cand[None, :, :], axis=2)
                d = np.maximum(d, 1e-4)
                kk = min(k, cand.shape[0])
                idx = np.argpartition(d, kk - 1, axis=1)[:, :kk]
                dd = np.take_along_axis(d, idx, axis=1)
                w = 1.0 / (dd ** power)
                w /= w.sum(axis=1, keepdims=True)

                new_w = np.zeros((n, 4), dtype=np.float32)
                new_j = np.zeros((n, 4), dtype=np.uint16)
                new_w[:, :kk] = w.astype(np.float32)
                new_j[:, :kk] = used[idx].astype(np.uint16)

                order = np.argsort(-new_w, axis=1)
                new_w = np.take_along_axis(new_w, order, axis=1)
                new_j = np.take_along_axis(new_j, order, axis=1)

            before_zero = int((old_w.sum(axis=1) <= 1e-6).sum())
            print(f"  顶点 {n:,}  修复前零权重 {before_zero:,}  "
                  f"修复后 {int((new_w.sum(axis=1) <= 1e-6).sum()):,}")

            replace_views[wv] = (new_w.tobytes(), 5126, 4)
            replace_views[jv] = (new_j.tobytes(), 5123, 4)

    # 重建 BIN
    new_bin = bytearray()
    new_views = []
    for idx, bv in enumerate(gltf.get("bufferViews", [])):
        if idx in replace_views:
            data, ctype, ncomp = replace_views[idx]
            while len(new_bin) % 4:
                new_bin.append(0)
            entry = {"buffer": 0, "byteOffset": len(new_bin), "byteLength": len(data)}
            if "target" in bv:
                entry["target"] = bv["target"]
            new_views.append(entry)
            new_bin += data
            continue
        data = BIN[bv["byteOffset"]: bv["byteOffset"] + bv["byteLength"]]
        while len(new_bin) % 4:
            new_bin.append(0)
        entry = {"buffer": 0, "byteOffset": len(new_bin), "byteLength": len(data)}
        for kk in ("target", "byteStride"):
            if kk in bv:
                entry[kk] = bv[kk]
        new_views.append(entry)
        new_bin += data

    gltf["bufferViews"] = new_views
    gltf["buffers"] = [{"byteLength": len(new_bin)}]
    write_glb(dst, gltf, bytes(new_bin))
    print(f"输出 {dst}  {dst.stat().st_size/1e6:.1f} MB")


if __name__ == "__main__":
    main()
