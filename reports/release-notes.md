# 《清空》V0.1 · 实机证据与资产（不入库的大文件）

仓库里只有代码、文档、12 张截图和验收报告；下面这些单文件超过 GitHub 仓库友好体积，放在这个 Release 里。
全部由本仓库的脚本生成，命令写在 `README.md` 的「大文件（不入库）」一节。

合计 1133MB / 8 个文件。校验用 SHA-256：

| 文件 | 大小 | SHA-256 |
| --- | --- | --- |
| `evidence/video/qingkong-full-playthrough.webm` | 395.5MB | `49b59fa75ea817f2da893fc31555359881a5c3384f87d70ba19e3a76ae183146` |
| `evidence/video/qingkong-full-playthrough.mp4` | 391.5MB | `0aa2d3064e822d25da0ba7bf64cb6d34fa89da82eb329da4a541b1a7d93ef41b` |
| `evidence/video/qingkong-showcase.mp4` | 49.8MB | `6342f4311434a6a206b115412a61180cd1ba07742e5d893c330c10b0732ea62f` |
| `evidence/video/qingkong-showcase-single-take.webm` | 35.6MB | `7bfe5767e05aea2d51199dfdebd0072e2da88a0f97a40afc01ae46c39bb55b09` |
| `evidence/video/qingkong-showcase-single-take.mp4` | 43.1MB | `e67b39daf084dee4e0eec9243de172632304f750b75f38dac9503cc71784b6a8` |
| `exports/qingkong-room.glb` | 137.4MB | `e8b914eab13c3b1eee08e901f7849c87dfd0b82799cd03bd42c2851cbfdfa7ff` |
| `exports/qingkong-room-empty.glb` | 33.9MB | `85b71ac10bcd6679ba0387624a2ade389667ef2f197dca1856059d94ef3ccbba` |
| `source-models/cloth-tiger.glb` | 45.9MB | `1c307e7008f6cf5761480f76e12b60490f23637d00db6f3c0e9cf4b8bae2ee92` |

### `qingkong-full-playthrough.webm`

一镜到底实机通关录像（原始，页面内 MediaRecorder 直出 vp9/opus）。1022s，从点「开始」到关灯带门，中途不断录：40/40 装箱、3 件家具推开、11 条记忆、`flow.finished`。这是任务书要求的那条「开始到结束连续游玩」的证据。

### `qingkong-full-playthrough.mp4`

上一条的 ffmpeg 转码（libx264 crf20 + aac），内容与画质一致，只为兼容播放器/投稿平台。17:00.6。

### `qingkong-showcase.mp4`

**交付用的 60–90s 核心体验片段**（87.8s）。由 `scripts/cut-showcase.mjs` 按 `reports/record-full.json` 的时间轴从上面那条连续录像里裁剪拼接：进门 → 拿起并翻看 → 放进分类箱 → 开抽屉取物 → 推开衣柜露出身长线 → 关灯带门。素材全部是同一段真实游玩画面，没有补拍、没有预渲染。

### `qingkong-showcase-single-take.webm`

完全不剪辑的第二版核心片段（88.4s 单条）。只收 5 件遗物，走不到 `flow.canLeave`，所以不含结局——门与灯会被「活还没干完」挡下，这是玩法门槛而非缺陷。放这里是为了证明画面经得起逐帧看：没有任何剪辑点。

### `qingkong-showcase-single-take.mp4`

上一条的 mp4 转码（87.2s）。

### `qingkong-room.glb`

整间房间（含家具与全部遗物）的场景导出，144.1MB / 381 网格 / 511,464 面。贴图是运行时 CanvasTexture 烘焙后的位图，实例化网格被展开——所以面数与体积都不等于游戏内每帧实际绘制的量，仅作资产复核与存档。由 `node scripts/export-glb.mjs` 生成。

### `qingkong-room-empty.glb`

同一场景去掉所有遗物与部分家具后的空房间导出，35.6MB / 203 网格 / 3,714 面。由 `node scripts/export-glb.mjs --empty` 生成。

### `cloth-tiger.glb`

V2Fun 官方 3D 生成的原始输出（mesh pro，with_texture/pbr_texture/hd_texture 全开，48.2MB / 8K 贴图 / 499,864 面）。游戏实际加载的是 `assembly/public/models/cloth-tiger.glb`（17.6MB，`scripts/prep-tiger.py` 重采样贴图后的版本）。原始件放这儿是为了让 V2Fun 的使用可核对：SHA-256 与 `references/provenance.json` 里的 `sha256` 字段一致。

## 怎么验这些画面是真的

- 录像里每一次拾取/装箱都会推进 HUD 的计数器（0→40），中途没有跳变；结尾「关灯 → 带上门」是 `flow.leave()` 的正常出口。
- `node scripts/play.mjs` 会在你机器上重跑同一条路径（自动驾驶只经 `Input.injectKey/injectLook/injectButton` 发真实输入事件，不改游戏内部状态），结果写 `reports/playthrough.json`。
- `node scripts/verify.mjs` 的 12 项里包含首帧像素有效性、帧率、四段实机操作链路，输出 `reports/verify.json`。
