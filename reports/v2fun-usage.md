# V2Fun 实际使用记录 · 《清空》V0.1

日期：2026-12-01 ｜ 账户区：cn（`api.v2fun.art`）｜ Skill：`v2fun-ai-3d 1.0.0`（bundled runtime）
凭证：只落在项目根 `.env` 的 `V2FUN_API_KEY`，未写入任何代码、报告、日志或聊天。台账里出现过的带签名下载 URL 属于一次性地址，不外传。

## 一、按官方 Skill 流程走了哪些环节

| 官方要求（SKILL.md / references） | 本项目实际做法 | 证据 |
| --- | --- | --- |
| `Execution rules`：先定建模路线（程序化 / AI 网格），AI 只用在真正需要的部件 | 混合建模：12 个部件族里只有 1 件走 AI 网格，其余程序化几何 + 程序化 CanvasTexture | `parts-manifest.json` |
| `Authorization and service use`：付费调用前要有明确授权与预算闸门 | 用 `scripts/task_budget.py` 建 `api-jobs/budget-ledger.json`，上限 `images=0, meshes=1`，授权原文写进台账 | `api-jobs/budget-ledger.json` |
| `references/ai-generation.md`（官方 Skill `v2fun-ai-3d 1.0.0` 自带文档，未随本仓库分发）：单视图参考先做一次 V2Fun image-edit 生成 front/side/rear 三联图 | **偏离并已如实记录**：余额 53 积分，三联图要 10 积分，会让 47 积分的网格生成提交不了（53−10=43<47）。三联图改由本地 ImageGen 生成并标注来源，V 记 0，不冒充 V2Fun 图像产物 | `parts-manifest.json.aiGeneration`、`references/provenance.json` |
| 提交 `/3d_models/meshes` 并轮询状态 | `scripts/v2fun_generate.py` 单图路径提交，`task_status.py` 轮询 QUEUED→PROCESSING→COMPLETED | `api-jobs/cloth-tiger-generate.log`、`api-jobs/cloth-tiger.json` |
| 下载后核对产物 | 官方 `scripts/inspect_glb.py` 核对面数/贴图口径；本项目场景含实例化网格，官方脚本的面数口径需要按 `accessors` 自己复核（上一轮已踩坑并记录） | 长期记忆 / `reports/known-issues.md` |
| `references/threejs-runtime.md`：生成资产进运行时前要做体积治理 | `scripts/prep-tiger.py`：8192→2048 / →1024 重采样，48.2MB→17.6MB；几何保留原样（主角道具，细节不能丢） | `assembly/public/models/cloth-tiger.glb` |
| `references/project-state.md`：项目状态与来源可追溯 | `parts-manifest.json` + `references/provenance.json`（task uuid、参数、起止时间、双 sha256、余额前后） | 同左 |

## 二、这一次付费调用

```
endpoint   /3d_models/meshes
parameters model=pro, with_texture=true, pbr_texture=true, hd_texture=true, block=false
task_uuid  2fee2465-b598-49b3-9bd4-7758d5190ae7
created    1796115485      completed 1796115708      → 223 s
产物        1 mesh / 297,339 顶点 / 499,864 三角面 / 2 张 PNG 贴图（8192 级）
下载        48,174,148 bytes → source-models/cloth-tiger.glb
sha256      1c307e7008f6cf5761480f76e12b60490f23637d00db6f3c0e9cf4b8bae2ee92
积分        53.0 → 6.0（本次 47 积分，无重提、无图像调用）
```

## 三、生成资产在游戏里承担什么（不是装饰）

`assembly/public/models/cloth-tiger.glb` 由 `assembly/src/main.js` 的 `MODEL_URL` 经 `GLTFLoader` 挂到木匣内锚点上，替换掉程序化占位布老虎：

1. 它藏在衣柜里那只**上锁的木匣**中——必须先在其他抽屉/台面找到黄铜钥匙（`key-brass`）才打得开；
2. 打开后是 40 件遗物里唯一的 `hero` 件，可被拿在手里端详、翻面——脚底补丁上绣着「静」字，是她一直没舍得扔的东西；
3. 取出它会触发 `b-tiger` 叙事节拍，并作为一件正式遗物计入分类装箱——不装完不能关灯出门；
4. 若加载失败，`clothTigerPlaceholder()`（`assembly/src/world/items.js`）会顶上，流程不断，但 `window.__qingkong.tiger` 会记录 `ok:false`，验收项 `资产: V2Fun 布老虎已挂载` 会如实失败。

## 四、没做的事

* 没有第二次付费调用（余额 6.0 积分，不够任何一次网格生成）；
* 没有用 V2Fun 生成图像/视频；房间里的所有贴图、音效、双手、家具、39 种程序化遗物与全部文案都是本地生成的（无配音，文本以字幕/手账呈现）；
* 没有把 AI 网格用在需要精确接口的位置（抽屉内胆、锚点、碰撞盒全部程序化），这是当时决定只做一件 AI 部件的原因。

---

# 五、参赛版扩展（2026-12-04，为 V2Fun 2026 3D AI 黑客松国内赛区）

## 5.1 为什么扩

赛道「房间异想 / One Room, Infinite Worlds」六奖项里有「最佳 V2Fun 产品应用奖 ¥5,000」，直接看使用深度。V0.1 只有 1/40 件遗物是 V2Fun 生成（2.5%），这是硬伤。决定：把资产层重做成 V2Fun 深度版。

## 5.2 生成方式：网页版（不是 API）

API key 已失效，改用 v2fun.art 网页版。实测结论：

| 项 | 网页版 | 11-30 API 版 |
| --- | --- | --- |
| 面数 / 顶点 | 499,998 / 263,716–293,912 | 499,864 / 297,339 |
| 贴图 | 2 × 8192 PBR | 2 × 8192 PBR |
| 单件耗时 | 5–6 分钟 | 223 秒 |
| 单件积分 | 47 | 47 |

**同一后端、同一质量**，网页版只是不需要 API key。体积治理后（贴图 8192→2048/1024，PNG→JPEG q88）单件 40–57 MB → 12–13 MB。

## 5.3 参考图来源与处理

参考图全部由**本地 ImageGen 生成**（不是 V2Fun 生图），统一为「博物馆物件档案照」风格：1024×1024、纯浅灰背景、正面 3/4 视角、柔和光、物件占画面 75%。

处理链：`scripts/clean-refs.py` → 从左侧同水平带取背景覆盖右下角 → 羽化过渡 → 抹掉 ImageGen 的「AI生成 WORKBUDDY」水印（不抹会被烘进模型贴图）。

记录几个被实证否决/修正的做法：
- prompt 前缀会被模型当成品牌名印在物件上（表盘印出「QINGKONG」）→ 前缀改为不显眼的编号，且有文字表面的物件必须显式指定内容或要求 blank；
- 单视图会产生左右歧义（布老虎左耳蓝→黄）→ 关键件补侧视图；
- 一对鞋生成会粘连 → 改单只，游戏内镜像；
- 毛发类（胎发）不可用，发丝对 image-to-3D 是灾难 → 该件不做 AI 化。

## 5.4 接入清单（`assembly/src/main.js` 的 `V2FUN_SWAPS`）

通用加载器 `loadV2FunItem(url, targetMaxDim, opts)`（`assembly/src/world/items.js`）：

| 遗物 id | 模型 | 目标最长边 | 特殊处理 |
| --- | --- | --- | --- |
| `radio` 电子管收音机 | radio-1972.glb | 0.42 m | 最长边含天线，箱体实际更小 |
| `shoes-his` 他擦亮的皮鞋 | shoes-his-2011.glb | 0.27 m | 单只生成，游戏内镜像 |
| `key-brass` 黄铜钥匙 | key-brass-1975.glb | 0.06 m | AI 长边在 Y 轴 → 绕 Z 转 −90°；`yOffset:'center'` |
| `wall-clock` 停摆的挂钟 | wall-clock-1989.glb | 0.46 m | AI 输出平躺 → 绕 X 转 −90° 立起贴墙 |
| `glasses-read` 老花镜 | glasses-read-1996.glb | 0.14 m | AI 镜腿朝上 → 绕 X 转 −90° 平放 |
| `watch-his` 停住的手表 | watch-his-2011.glb | 0.22 m | 表带平铺长条，正好平放抽屉 |
| `mug-award` 搪瓷缸 | mug-award-1978.glb | 0.095 m | — |
| `lamp-oil` 煤油灯 | lamp-oil-1955.glb | 0.32 m | — |
| `suitcase` 旧皮箱 | suitcase-1972.glb | 0.55 m | AI 比例偏方（1.8:1.33:1.44），缩到 0.55 |
| `medal` 奖章 | medal-1983.glb | 0.15 m | AI 是绶带垂下 1.8，按绶带总长缩放 |
| `shirt-his` 他的衬衫 | shirt-his-2003.glb | 0.62 m | 是**挂在衣柜横杆上**的，不是平放 → 绕 Z 转 90° 竖挂 |
| `thimble` 顶针 | thimble-1965.glb | 0.022 m | AI 输出带离群顶点（bbox 1.8³）→ 必须用**鲁棒包围盒**，否则主体被压成 3mm |

共 **12 件接入游戏**（占 40 件遗物的 30%，V0.1 时为 1 件 / 2.5%）。

四条通用规则（写进代码注释）：
1. **归一化：V2Fun 输出最长边固定 1.8**，`scale = 目标尺寸 / 1.8`；
2. **原点约定不同**：AI 网格原点在几何中心，程序化物件原点在底部 → 替换后 `position.y += size[1]/2`；
3. **材质必须压金属度**：场景无环境贴图，PBR 金属会发黑 → `metalness=0.06`、`roughness=1`、去 `metalnessMap`；
4. **离群顶点要剔**：部分输出带杂散顶点把 bbox 撑成大立方体 → 用顶点 1%/99% 分位的鲁棒包围盒，且仅当比原始 bbox 小 8% 以上才采纳。

## 5.5 明确不做 AI 化的件及原因

| 件 | 原因 |
| --- | --- |
| `wooden-box` 木匣 | 有开合动画（`lid` 独立枢轴 + 锁扣 + 内容锚点），AI 网格一体成型、盖子无法分离，替换会断掉 b-box 节拍与取布老虎流程 |
| 平面类（字条/信/车票/奖状/相册/出入证/质检本） | 程序化贴图更省，AI 生成面数爆炸 |
| 软体类（被褥/枕头/椅布） | 程序化软塌感更自然 |
| 毛发类（胎发） | 发丝无法生成 |
| 简单几何（碗/杯/药盒/软尺/梳子/放大镜/笸箩/饼干盒/老虎钳/布鞋） | lathe/box 已足够 |

## 5.6 已知质量偏差（作品说明里主动交代）

| 现象 | 原因 |
| --- | --- |
| 挂钟指针生成成 10:10 而非 10:47 | AI 无法精确控制指针角度，与「停在 10:47」的叙事设定冲突（小尺寸下不易察觉） |
| 奖章底部被印「北京工会会员」 | 模型自行想象文字，与「国棉三厂」设定不符（该件为第二梯队，可重跑） |

## 5.7 可复现脚本

| 脚本 | 作用 |
| --- | --- |
| `scripts/clean-refs.py` | 参考图水印清除 + 规范化命名 |
| `scripts/prep-v2fun.py` | 批量贴图治理（参数化 base/other 上限） |
| `scripts/probe-v2fun.mjs` | 把替换件摆到空地拍特写，验证接入质量 |
| `scripts/diagnose-v2fun.mjs` | 打印各替换件的世界坐标/bbox/可见性，用于诊断朝向与尺寸 |
| `SPEC/v2fun-hackathon-plan.md` | 参赛资产升级计划 + 全部实证记录 |


---

# 六、AI 手（2026-12-05，为参赛版第一人称观感）

## 6.1 链路（全 V2Fun，网页端）

| 环节 | 做法 | 产物 |
| --- | --- | --- |
| 参考图 | V2Fun 生图（0 积分，Qwen-Image-2.1 + 「T 形姿势」预设）：中年男性、灰蓝工装、五指张开 | 资产库「一位男子张开双臂站立」 |
| 图生 3D | Pro + 贴图 + 8K + PBR，47 积分，约 5 分钟 | 「张开双臂的男子」500,000 面 / 293,507 顶点 |
| 自动绑骨 | 查看器底部「绑定骨骼」→ 对齐 → 标记点（自动识别准确）→ 计算，约 2 分钟 | 「手持木棍的男子」61 关节、双手五指 ×4 节指骨齐全 |
| 裁切 | `scripts/crop_region.py --sphere`（已修复 accessor/蒙皮/贴图重写 bug），左右手各一刀 | worker-hand-L/R.glb（各 25.5MB） |
| 贴图治理 | `scripts/prep-v2fun.py` 8192→2048 | 各 2.4MB，进 `assembly/public/models/` |

绑骨入口备忘：模型查看器底部悬浮坞的「绑定骨骼」主按钮（不在动画页、不在资产卡菜单）。绑骨结果由 V2Fun 服务端经 Blender 导出（generator=Khronos glTF Blender I/O）。

## 6.2 接入方式（`assembly/src/player/hands.js`）

- 加载裁切件 → 按骨骼（腕/中指根/食指根/小指根）计算对齐基，把腕部钉在程序化手掌原点、手指对齐 +Z、掌心 -Y；手长按腕→中指根距离缩放到 0.088m。
- 隐藏程序化手套外观，保留 grip/pinch 锚点与全部交互数学；9 种 POSES 的 curl 值直接叠加到 LeftHand{Thumb,Index,Middle,Ring,Pinky}1-3 指骨的 rest 旋转上（+X 轴，左右手同号，已用 `scripts/probe-hand.mjs` 实测）。
- **右手用左手镜像**（wrap.scale.x 取负）：右手裁切件混入了绑骨测试动作里"木棍"的拉伸杂散面（几何在掌区、权重跨骨，裁切删不掉），镜像件干净且省事。

## 6.3 顺手修掉的项目级 bug

`assembly/src/core/renderer.js` 从未 `scene.add(camera)` —— 挂在相机下的手从 V0.1 起就没有渲染过（历次验收截图均无手，自动门禁与人工复核都没发现）。已补一行并注释。修复后 AI 手与程序化手（fallback）都可见。

## 6.4 结论（2026-12-05 实机评审后修订）

**AI 手观感未过真人评审（指缝张开僵硬、贴图串色、近景恐怖谷），默认不启用**，
`hands.js` 改回程序化白手套（白手套恰好贴合"遗物整理师"的行业设定），AI 手代码与资产保留为实验路径
（`globalThis.__QK_AI_HANDS = true` 可开启）。相机未入场景的 bug 修复仍然有效——程序化手因此首次真正可见。

## 6.5 原记录的待打磨项（若未来重启 AI 手）

- AI 手静止姿态沿用参考图的"五指张开"，relax/open 姿态下指缝偏大，需要加基础并指偏移；
- 袖口段偏粗偏长，近景占比大，可再裁短或缩径；
- 手指贴图在 2048 下仍有轻微串色（袖口色沁到指侧），必要时对手部 UV 区域单独提分辨率；
- 拿取小件时手与物的相对位置沿用程序化锚点，细看有穿模，需要按件微调 grip 偏移。

## 6.6 积分与额度

本次消耗：图生 3D 47 积分（绑骨与生成参考图未显示单独扣费）。账户余额 5639 → 5592（网页端读数）。API 积分池未动用。
