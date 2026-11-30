# 第三方组件、模型来源与许可说明

本项目的 [MIT License](LICENSE)（`Copyright (c) 2026 Antigravity GPT-SoVITS Voice contributors`）仅覆盖本项目自行开发且有权授权的插件代码、原生助手源码与安装脚本。第三方内容遵循其原有许可证，包括外部软件、预训练模型、角色权重、参考音频、角色头像、台词文本及相关名称与商标。

核验记录更新日期为 `2026-12-01`。

## 第三方资源使用要求

本项目接入的声音模型、参考音频、台词、角色头像及相关合成内容仅供**非商业学习、研究与交流，严禁商用**。具体资源同时遵循原作者发布的许可及原始素材权利方的要求。

使用或转载相关资源时，须保留原模型作者与整理者署名、模型发布链接、游戏与配音等素材出处、原始许可证和版权声明。修改过的资源应标明修改内容。第三方图片与声音材料的版权归相应权利方所有，项目维护者负责插件开发与资源接入。

MIT License 适用于本项目自有代码。第三方资源的商业使用、再分发与署名条件须逐项查阅对应来源。授权不明确时，请先联系相应权利方确认使用范围。

## 第三方软件与运行环境

| 组件 | 来源与提供方 | 许可状态与本项目处理方式 |
|---|---|---|
| GPT-SoVITS | [bilibili/GPT-SoVITS](https://github.com/bilibili/GPT-SoVITS)（项目贡献者） | 上游源码采用 MIT License；本仓库不打包引擎源码或整合包，仅通过本地接口调用。上游原始许可证保存在 [LICENSES/GPT-SoVITS-MIT.txt](LICENSES/GPT-SoVITS-MIT.txt) |
| Antigravity 与 Sidecar SDK | 由使用者本机安装的 Antigravity 提供 | 本仓库仅包含插件侧接入代码，不分发宿主程序或 SDK 实现；按提供方条款使用，不归入本项目 MIT 范围 |
| Python、Node.js、FFmpeg、7-Zip（`7zr.exe`）及运行依赖 | 由使用者自行安装，或由 Windows 引导脚本从各自官方发布渠道下载 | 运行时与依赖本体不随本仓库分发，各自原始许可证独立适用 |

### GPT-SoVITS 上游版权声明

GPT-SoVITS 上游许可证载明 `Copyright (c) 2024 RVC-Boss`（原文见 [LICENSES/GPT-SoVITS-MIT.txt](LICENSES/GPT-SoVITS-MIT.txt) 及上游仓库 [LICENSE](https://github.com/bilibili/GPT-SoVITS/blob/main/LICENSE)）。分发其源码或重要代码片段时须保留上游原始版权与许可声明；本项目根目录 `LICENSE` 的署名仅针对本项目自有插件代码，不替代上游署名。

## 外部模型、参考音频与角色头像来源

模型权重与参考音频由使用者在本地按需获取，下载配方和公开来源索引随代码提供。96 × 96 WebP 角色缩略图随插件分发，用于本地模型目录展示。README 的 1.8.1 版实际界面截图使用独立的空声线库演示环境，以崩坏：星穹铁道作为浏览示例。截图中展示的角色形象与游戏名称按本页所列来源和权利归属署名。

下表中的“**待核验**”表示逐项许可核验仍有待完成。下载、使用或再分发前，应查阅对应发布页、模型卡和归档包内的授权文件，遵守本页的非商业使用要求及来源条款。

| 资源内容 | 发布者或提供方 | 来源页面 | 许可核验状态 |
|---|---|---|---|
| GPT-SoVITS 基础预训练模型与官方整合包 | 各模型发布者，经 `lj1995` 仓库汇总提供 | [lj1995/GPT-SoVITS](https://huggingface.co/lj1995/GPT-SoVITS)、[lj1995/GPT-SoVITS-windows-package](https://huggingface.co/lj1995/GPT-SoVITS-windows-package) | 各基础模型需分别核验，不因引擎源码采用 MIT 而一并视为 MIT |
| 昔涟（崩坏：星穹铁道）模型权重 | `ildyrasm` | [HSR-Cyrene-GPT-SoVITS](https://huggingface.co/ildyrasm/HSR-Cyrene-GPT-SoVITS) | **已核验**：[模型卡](https://huggingface.co/ildyrasm/HSR-Cyrene-GPT-SoVITS/blob/main/README.md) 标注 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)，含署名与非商业使用限制；插件代码的 MIT 许可不解除该条件 |
| 昔涟参考音频与对应台词 | BWIKI 页面及原始游戏素材权利方 | [昔涟语音页](https://wiki.biligame.com/sr/昔涟/语音) | 待核验；原始配音与游戏素材权利归相应权利方所有 |
| 遐蝶、流萤、花火、爱莉希雅等集合模型资源 | `aihobbyist` 整理集合（原模型作者需逐项确认） | [GPT-SoVITS_Model_Collection](https://modelscope.cn/models/aihobbyist/GPT-SoVITS_Model_Collection) | 待核验；集合发布者不当然代表全部原模型作者及素材权利方 |
| 纳西妲模型权重 | `BigPancake01` | [GPT-SoVITS_Mihoyo](https://huggingface.co/BigPancake01/GPT-SoVITS_Mihoyo) | 待核验；配套参考音频另引自公开集合资源，详见下载配方 |
| 丛雨模型资源 | `cubewhy` | [Murasame-chan-GPT-SoVits](https://huggingface.co/cubewhy/Murasame-chan-GPT-SoVits) | 待核验 |
| 碧蓝航线模型资源（独角兽、柴郡、信浓等） | `Moear` | [AzurLane-GPT-SoVITS-v2ProPlus](https://huggingface.co/Moear/AzurLane-GPT-SoVITS-v2ProPlus) | 待核验 |
| 唐语歌模型资源 | `shiqianyan` | [TangYuGe-GPT-SoVITS-v2ProPlus](https://huggingface.co/shiqianyan/TangYuGe-GPT-SoVITS-v2ProPlus) | 待核验 |
| 亚托莉模型资源 | `2DIPW` | [ATRI_GPT-SoVITS](https://huggingface.co/2DIPW/ATRI_GPT-SoVITS) | 待核验 |
| BanG Dream! Poppin'Party 模型资源 | `HELPMEEADICE` | [GPT-SoVITS-BanG-Dream-PPP](https://modelscope.cn/models/HELPMEEADICE/GPT-SoVITS-BanG-Dream-PPP) | 待核验 |
| 其他公开目录候选模型 | 各原模型作者及资源整理者 | 每张角色卡的“模型来源”，以及 [模型配方](configs/model-library.json) 与 [模型目录](assets/model-catalog.json) | 待逐项核验，须追溯原模型作者与原始素材 |

## 游戏素材与头像出处

游戏名称、角色形象、原始配音、台词及相关商标的权利归原游戏厂商、配音及其他相应权利方所有。下表列出本项目使用的图片提供站点，具体图片与角色的对应关系记录在头像索引中。

| 游戏 | 素材权利方与图片提供入口 |
|---|---|
| 崩坏：星穹铁道 | HoYoverse / 米哈游及相关权利方，经 [星穹铁道 BWIKI](https://wiki.biligame.com/sr/) 提供 |
| 原神 | HoYoverse / 米哈游及相关权利方，经 [原神 BWIKI](https://wiki.biligame.com/ys/) 提供 |
| 崩坏3 | HoYoverse / 米哈游及相关权利方，经 [崩坏3 BWIKI](https://wiki.biligame.com/bh3/) 提供 |
| 绝区零 | HoYoverse / 米哈游及相关权利方，经 [绝区零 BWIKI](https://wiki.biligame.com/zzz/) 提供 |
| 鸣潮 | 库洛游戏及相关权利方，经 [鸣潮 BWIKI](https://wiki.biligame.com/wutheringwaves/) 提供 |
| 明日方舟 | 鹰角网络及相关权利方，经 [PRTS Wiki](https://prts.wiki/) 提供 |
| 碧蓝航线 | 蛮啾、勇仕及相关权利方，经 [碧蓝航线 BWIKI](https://wiki.biligame.com/blhx/) 提供 |
| 蔚蓝档案 | NEXON Games、Yostar 及相关权利方，经 [SchaleDB](https://schaledb.com/) 提供 |
| 胜利女神：妮姬 | SHIFT UP 及相关权利方，经 [妮姬 BWIKI](https://wiki.biligame.com/nikke/) 与 [Nikke.gg](https://nikke.gg/characters/) 提供 |
| BanG Dream! 少女乐团派对 | Bushiroad、Craft Egg 及相关权利方，经 [BanG Dream! BWIKI](https://wiki.biligame.com/bangdream/) 与 [Bestdori](https://bestdori.com/) 提供 |
| ATRI -My Dear Moments- | ANIPLEX.EXE、Frontwing、枕及相关权利方，来源为 [官方角色页](https://atri-mdm.com/character/?chara=atri) |
| 千恋＊万花 | YUZUSOFT 及相关权利方，经 [VNDB 角色页](https://vndb.org/c44770) 提供 |
| 夏日花火 | 官方开发者、画师及相关权利方，来源为 [Steam 官方角色介绍](https://store.steampowered.com/app/1787120/) |

头像索引逐项记录角色名、游戏、图片来源页、原始文件地址与缩略图下载地址。图片仅作缩小、裁剪及 WebP 压缩，原始图片版权和来源站点条款持续适用。逐图再分发许可尚待核验，缓存和署名记录只反映来源核对与技术处理。缺少可靠来源或下载失败的条目列在缓存覆盖清单中。[头像来源索引](assets/character-portraits/index.json) · [缓存覆盖清单](assets/character-portraits/coverage.json)

### 权利边界说明

- 模型训练者或整理者在模型卡上声明的许可证，并不自动授予原作品角色形象、原始配音录音、配音演员声音人格权或相关商标的许可。
- 本项目在配置与索引中引用作品名、角色名、台词及来源链接，仅用于本地配置识别与完整性核对，不构成额外权利授权，也不表示任何游戏厂商、Wiki 站点或模型作者为本项目背书。
- 切勿根据本插件代码采用 MIT License 推断所下载的模型、参考音频或头像图片可商用或可再分发。许可状态不明确时，请向相应权利方确认。

## 下载配方与完整性校验说明

- **预设角色配方（[configs/model-library.json](configs/model-library.json)）**：记录预设角色的公开下载链接、压缩包内成员路径、文件大小、SHA256 校验值与参考音频对应台词（例如昔涟的三段参考音频均通过公开 Wiki 直链下载并校验原始 SHA256）。
- **公开模型目录快照（[assets/model-catalog.json](assets/model-catalog.json)）**：技术可用性整理日期为 `2026-11-25`，共收录 `2270` 项公开直链候选（排除网盘私有分享链接）。
- **角色头像索引（[assets/character-portraits/index.json](assets/character-portraits/index.json)）**：覆盖完整目录的角色标识与来源状态，已缓存图片随插件安装。运行时优先读取本地图片，缺少文件时可从已记录来源重试下载。

下载管理器执行的域名白名单检查、SHA256 比对与试音合成测试仅用于保障文件完整性和本机技术可用性，不代表已完成版权或许可合规审查。

## 署名更正与资源移除

权利方可通过仓库 Issue 提供涉及的角色或文件、原始来源及权属说明。维护者据此核对署名、修正链接或移除对应缓存与下载索引。[资源反馈](https://github.com/FelixMubi/antigravity-gpt-sovits-voice/issues)
