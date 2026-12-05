# 清空 · V0.1

一间 5.4m × 4.5m × 2.86m 的老公寓卧室。你是受雇的遗物整理师：把周秀兰（1943—2026）留下的东西一件件拿起来、翻看、分类装箱，
把柜子床挪开，最后关灯、带上门。房间越来越空，一个人的一生越来越完整。

* 第一人称自由走动 + 空间观察，手和手臂会自然伸出去
* 拿起 / 端详 / 手中翻转 / 开抽屉、开柜门、掀匣盖
* 真的把东西搬进四个分类箱（留下 / 捐赠 / 回收 / 丢弃）
* 大件家具要按住键子一寸寸推开，身后的墙才有话要说
* 随着房间变空：光线走完一个下午（下午 → 黄昏 → 傍晚 → 只剩台灯），混响随空间变大而变长
* 40 件遗物、三幕节奏、11 条叙事节拍全部由物件本身触发，没有解释性弹窗剧情

技术：Three.js 0.187 + Vite 8.4，纯浏览器运行，无外部资源下载（除一件 V2Fun 生成的网格）。
除布老虎外，全部几何、贴图、音效都是运行时程序化生成的。

## 跑起来

```bash
npm install
npm run dev            # http://127.0.0.1:5199
```

或直接开静态构建：

```bash
npm run build && npm run preview
```

## 操作

| 输入 | 作用 |
| --- | --- |
| 鼠标移动 / 右键拖动 | 转头观察（右键拖动是「细看」模式，可凑近一件东西） |
| W A S D | 走动，Shift 快走，C 或 Ctrl 蹲下 |
| E / 左键 | 对准后拿起、放进、拉开、推开（大件要**按住**） |
| 手里有东西时 E 对准箱子 | 放进分类箱 |
| R | 手里的东西翻到背面 |
| F | 就地放下（Q 同义） |
| J | 打开手账（已经想起的记忆 + 每件东西的缩略图） |
| Esc | 关手账 |

## 目录

```
assembly/                 vite 根
  index.html              HUD / 标题 / 手账 / 结局层
  src/core/               renderer(昼夜光照关键帧) textures(程序化贴图) audio(运行时合成 foley) input
  src/world/              spec.js 是唯一尺寸来源：房间、窗、门、家具占地、分类箱、出生点
                          room / furniture / items(39 种程序化遗物) / populate / anchors / layout(遗物清单与故事)
  src/player/             controller(圆 vs 扩张 AABB) hands(手腕 IK + 指节姿态表)
  src/game/               interact carry sorting move flow narrative hud nav autopilot
  public/models/          cloth-tiger.glb —— V2Fun 生成、脚本重采样后的游戏用资产
source-models/            V2Fun 原始 GLB（48MB / 8K 贴图），生成记录，不进构建
api-jobs/ budget-ledger.json 等   V2Fun 提交台账（含带签名的一次性 URL，勿提交勿外传）
scripts/                  serve verify play record probe debug export-glb cut-showcase shots prep-tiger
evidence/screens/         验收与过程截图
evidence/video/           实机录像
reports/                  verify.json playthrough.json record-*.json v2fun-usage.md known-issues.md
SPEC/                     设计说明与进度
```

## 验收 / 通关 / 录像

```bash
node scripts/verify.mjs              # 12 项：启动、内容、场景合法性、首帧像素、帧率、四段实机操作、叙事、资产
node scripts/verify.mjs --only 操作   # 只跑实机操作链路（--headed 可看窗口）
node scripts/play.mjs                # 自动驾驶完整走一遍，逐件记录，输出 reports/playthrough.json
node scripts/record.mjs --mode full      # 一镜到底实机录像（画面+声音）
node scripts/record.mjs --mode showcase  # 60–90 秒核心体验片段（单条不剪辑，只收 5 件，故不含结局）
node scripts/cut-showcase.mjs            # 从 full 成片切 60–90s 核心体验（交付用的 showcase）
node scripts/export-glb.mjs          # 把当前场景导出为 glb（存档/复核用，--empty 只导空房间）
```

验收脚本一律通过 `Input.injectKey/injectLook/injectButton` 发**真实输入事件**驱动游戏，
不改游戏内部状态——所以它跑通的路径和人在键盘上玩的是同一条。

## 大文件（不入库）

V2Fun 新增物件与手部模型统一挂在 **[Release v0.2](https://github.com/hhhh124hhhh/qingkong/releases/tag/v0.2)** 的 `qingkong-models-v0.2.zip`。下载后把压缩包内的 `models/` 合并到 `assembly/public/models/`；未下载时游戏自动使用程序化物件，不影响通关。

这八件（合计 1.19GB，含 SHA-256 清单）已挂在 **[Release v0.1](https://github.com/hhhh124hhhh/qingkong/releases/tag/v0.1)**，下表是本地路径与复现命令。

以下交付物单文件超过 GitHub 的 100MB 上限，只留在本地/网盘，仓库里给的是复现命令：

| 产物 | 体积 | 重新生成 |
| --- | --- | --- |
| `evidence/video/qingkong-full-playthrough.webm/.mp4` | 415MB / 411MB · 1022s 一镜到底 | `node scripts/record.mjs --mode full` → 再 `ffmpeg` 转 mp4 |
| `evidence/video/qingkong-showcase.mp4` | 52MB · 87.8s（交付用核心体验片段） | `node scripts/cut-showcase.mjs` |
| `evidence/video/qingkong-showcase-single-take.webm/.mp4` | 37MB / 45MB · 88.4s（不剪辑单条） | `node scripts/record.mjs --mode showcase` |
| `exports/qingkong-room.glb` · `qingkong-room-empty.glb` | 144MB / 36MB | `node scripts/export-glb.mjs [--empty]` |
| `source-models/cloth-tiger.glb` | 46MB · V2Fun 原始输出（8K 贴图） | 见 `reports/v2fun-usage.md`，付费额度已用完，不可重生成 |

游戏运行**不需要**以上任何一项：入库的 `assembly/public/models/cloth-tiger.glb`（17.6MB）才是实际加载的资产。
`api-jobs/`（含带签名的一次性下载 URL）与 `.env`（API Key）不入库。

## 已知问题与限制

见 `reports/known-issues.md`。V2Fun 使用记录见 `reports/v2fun-usage.md`。
