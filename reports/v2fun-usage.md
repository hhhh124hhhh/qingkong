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
