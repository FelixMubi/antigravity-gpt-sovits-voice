<p align="center">
  <img src="assets/logo.png" width="160" height="160" alt="Antigravity 语音伴侣的猫耳少女图标">
</p>

<h1 align="center">Antigravity GPT-SoVITS Voice</h1>

<p align="center">让 Antigravity 的回复，用你选择的声音读出来。</p>
<p align="center">A local GPT-SoVITS voice companion for Antigravity on Windows.</p>

<p align="center">
  <a href="INSTALL.md"><img src="https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-0078D4?style=flat-square" alt="Windows 10/11 x64"></a>
  <a href="release-info.json"><img src="https://img.shields.io/badge/version-1.8.1-8B5CF6?style=flat-square" alt="Version 1.8.1"></a>
  <a href="INSTALL.md#运行环境与硬件"><img src="https://img.shields.io/badge/Node.js-22%2B-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js 22+"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-64748B?style=flat-square" alt="MIT License"></a>
</p>

<p align="center">
  <a href="#快速安装">快速安装</a> ·
  <a href="#界面预览">界面预览</a> ·
  <a href="#支持的游戏">支持的游戏</a> ·
  <a href="#版权与资源使用">版权与资源使用</a> ·
  <a href="INSTALL.md">安装与排障</a> ·
  <a href="VALIDATION.md">开发与验证</a> ·
  <a href="https://github.com/FelixMubi/antigravity-gpt-sovits-voice/issues">问题反馈</a>
</p>

**Antigravity 语音伴侣**通过本机 GPT-SoVITS 合成角色语音，在侧边栏管理会话朗读、播放控制与声音库。面向 **Windows 10/11 x64** 开发与迭代。

**新安装从空声线库开始。** 角色模型由你在“模型管理”中选择、下载，再用于朗读。

**插件代码采用 MIT。第三方声音模型、参考音频与角色素材仅供非商业学习交流，严禁商用。** 使用与转载须遵守原作者许可，注明作者、模型发布页和素材出处。资源来源与使用要求见下方版权说明。[版权与资源使用](#版权与资源使用) · [第三方声明](THIRD_PARTY_NOTICES.md)

## 能做什么

| 功能 | 使用方式 |
|---|---|
| 按会话朗读 | 绑定需要播报的会话，自动朗读后续 AI 回复，也可新建专属语音会话 |
| 控制播放节奏 | 完整或简短播报，暂停、继续、停止本段，支持自适应、尽快播放与整段缓冲 |
| 管理角色模型 | 按角色、游戏、参考语言筛选，查看预计下载量，批量下载、重试与删除 |
| 选择朗读语言 | 默认纯中文，英文与复杂公式静默跳过，数字和常用单位自然朗读，也可选择自动识别或日语 |
| 清理朗读内容 | 从回复生成本地朗读副本，跳过代码块、行内代码、表格与网址，空段落直接略过 |
| 使用自己的声音 | 在“我的声音”录制或导入参考音频，核对文字后进行本地快速克隆 |
| 查看本机性能 | 记录合成耗时、音频时长与模型加载时间，按实测速度调整缓冲 |

## 界面预览

以下为 **1.8.1 版 Windows 插件的实际界面**，通过 Antigravity 官方 Sidecar SDK 在独立演示环境中运行。截图使用空声线库，语音服务关闭，尚未下载或选中角色模型。

模型管理以 **崩坏：星穹铁道** 作为默认浏览示例。角色卡上的游戏素材、模型和原始语音由第三方提供，可通过“模型来源”查看原发布页。截图中头像的权利与出处见第三方声明。[第三方声明](THIRD_PARTY_NOTICES.md)

<table>
  <tr>
    <th width="50%">模型管理 · 筛选与按需下载</th>
    <th width="50%">语音设置 · 中文朗读与播放</th>
  </tr>
  <tr>
    <td><a href="assets/screenshots/model-library.png"><img src="assets/screenshots/model-library.png" alt="崩坏：星穹铁道模型目录，空声线库，角色模型按需下载" width="420"></a></td>
    <td><a href="assets/screenshots/voice-settings.png"><img src="assets/screenshots/voice-settings.png" alt="语音设置与纯中文朗读规则，空声线库，语音服务关闭" width="420"></a></td>
  </tr>
</table>

<details>
<summary>查看“我的声音”的录音与音频导入界面</summary>

![我的声音实拍，提供录制参考音频和导入现有音频两个入口](assets/screenshots/voice-cloning.png)

</details>

## 支持的游戏

当前模型目录覆盖以下 **13 款游戏、2275 个角色条目**。条目包含可用角色、NPC 及部分不同服装或形态的声线，数量以随插件发布的目录快照为准。

| 游戏 | 角色条目 | 已缓存头像 |
|---|---:|---:|
| 崩坏：星穹铁道 | 120 | 96 |
| 原神 | 317 | 197 |
| 崩坏3 | 56 | 35 |
| 绝区零 | 54 | 35 |
| 鸣潮 | 67 | 32 |
| 明日方舟 | 378 | 378 |
| 碧蓝航线 | 903 | 903 |
| 蔚蓝档案 | 219 | 219 |
| 胜利女神：妮姬 | 153 | 153 |
| BanG Dream! 少女乐团派对 | 5 | 5 |
| ATRI -My Dear Moments- | 1 | 1 |
| 千恋＊万花 | 1 | 1 |
| 夏日花火 | 1 | 1 |

已随插件缓存 **2056 张角色缩略图**，可离线显示。其余 **219 项**暂未找到可核实的对应图片，包含 NPC、旁白及特殊条目，继续显示角色名占位。图片来源页、原始地址、裁剪参数与逐项缺图原因均公开记录。[头像来源索引](assets/character-portraits/index.json) · [缓存覆盖清单](assets/character-portraits/coverage.json)

模型兼容性和合成效果取决于对应权重、参考音频、GPT-SoVITS 版本及硬件。每张角色卡提供“模型来源”链接，下载前可查看发布者说明。

## 快速安装

### 交给本地 AI 安装

将下面这段话发给能操作本机文件和终端的 AI 编码助手。

```text
请将 https://github.com/FelixMubi/antigravity-gpt-sovits-voice
安装到我这台 Windows 电脑的 Antigravity 中。
先阅读 README.md 和 INSTALL.md，运行 Install.ps1 -CheckOnly 检查环境，
再执行安装并确认插件与 Sidecar 已启用。
安装完成后引导我打开“模型管理”，由我自己选择和下载角色模型。
```

### 在 PowerShell 中安装

复制整段到 PowerShell 运行，脚本会从 GitHub 获取源码并完成安装。

```powershell
$installer = Join-Path $env:TEMP 'antigravity-gpt-sovits-voice-install.ps1'
Invoke-WebRequest -Uri 'https://raw.githubusercontent.com/FelixMubi/antigravity-gpt-sovits-voice/main/Install.ps1' -OutFile $installer
powershell -NoProfile -ExecutionPolicy Bypass -File $installer
```

已经下载源码时，双击根目录的 **Install.cmd**，或在仓库目录运行下面的命令。

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\Install.ps1
```

安装器会优先复用已有的 Node.js 与 GPT-SoVITS 环境，编译 Windows 原生助手，并启用插件与 Sidecar。缺少引擎时会下载约 **8.84 GB** 的官方 NVIDIA 整合包。其他硬件及自备环境的配置方法见安装指南。[安装参数与硬件说明](INSTALL.md)

### 首次使用

1. 打开 Antigravity 左侧的 **语音伴侣**。也可从 **Customizations → Installed → 语音伴侣** 查看插件。
2. 进入 **模型管理**，按角色、游戏或参考语言筛选，确认预计下载量后点击 **下载**。试音验证通过后，角色会加入声线列表。
3. 回到 **语音设置** 选中声线，点击 **开启服务**，模型就绪后点击 **试听当前声线**。
4. 在 **播报会话** 中绑定当前会话或勾选已有会话。此后，该会话的新回复会自动朗读。

模型目录包含 2270 项公开候选与预设配方，界面合计展示 2275 张角色卡片。下载时会检查文件与模型加载情况，兼容性和听感仍取决于所选模型、引擎及本机硬件。

## 环境要求

| 项目 | 要求 |
|---|---|
| 系统 | Windows 10/11 x64 |
| Antigravity | 支持 Plugins 与 Sidecar，当前实测版本为 `2.36.0` |
| Node.js | `22+`，安装器可自动准备独立运行时 |
| GPT-SoVITS | 包含 `api_v2.py`、基础预训练模型与所需语言资源的引擎环境 |
| Python 与音频工具 | Python `3.9+` 及 GPT-SoVITS 依赖，FFmpeg / ffprobe，可复用官方整合包 |
| 原生助手 | 系统 `.NET Framework 4.8`，参考音频录制需要桌面应用麦克风权限 |

## 更新、数据与排障

重新运行安装命令即可更新。安装器会备份受影响文件，并沿用已安装声线与本机配置。模型权重和参考音频保存在所选 GPT-SoVITS 工程中，下载任务、面板设置与运行日志保存在本机。

| 文档 | 内容 |
|---|---|
| [安装与排障指南](INSTALL.md) | 自定义路径、安装核对、数据目录、更新回滚、端口和代理问题 |
| [开发与验证记录](VALIDATION.md) | 本地构建、回归测试命令、Windows 实机结果与待验证事项 |
| [第三方声明](THIRD_PARTY_NOTICES.md) | 引擎、模型、参考素材、头像来源与许可核验状态 |

## 参与开发

在已准备 GPT-SoVITS 依赖的 Windows 环境中运行下面的命令。将 Python 路径替换为你的实际位置。

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\build_windows_helper.ps1
$env:VOICE_TEST_PYTHON = 'C:\path\to\GPT-SoVITS\runtime\python.exe'
$env:PYTHONDONTWRITEBYTECODE = '1'
npm test
```

欢迎通过 Issue 反馈可复现的问题，提交时请附上插件版本、系统、引擎与显卡信息、复现步骤和已脱敏的日志。实现基于 GPT-SoVITS 与 Antigravity Sidecar 接口。[GPT-SoVITS](https://github.com/bilibili/GPT-SoVITS) · [Antigravity Sidecars](https://antigravity.google/docs/sidecars/)

## 许可证

**插件代码采用 MIT License。** 本项目自有插件代码、原生助手源码与安装脚本可依照 MIT 使用、修改、分发及商用，须保留许可证原文与版权声明。[MIT License 全文](LICENSE)

**接入的第三方声音模型、参考音频与游戏素材仅供非商业学习交流，严禁商用。** 第三方内容遵循其原有许可证，具体资源同时遵守原作者与原素材权利方的使用条件。模型及素材的作者、出处与逐项许可核验状态见第三方声明。[第三方声明](THIRD_PARTY_NOTICES.md)

仓库提供插件源码、安装脚本、公开资源索引、角色缩略图与插件界面截图。GPT-SoVITS 引擎、预训练模型、角色权重及参考音频由用户在本地准备，角色模型由用户自行选择下载。

## 版权与资源使用

| 内容 | 版权与使用要求 |
|---|---|
| 本项目自有插件代码、安装脚本与原生助手源码 | MIT License，允许商用，须保留许可证与版权声明 |
| GPT-SoVITS 引擎 | 由 [bilibili/GPT-SoVITS](https://github.com/bilibili/GPT-SoVITS) 及其贡献者提供，遵守上游许可证 |
| 声音模型与参考音频 | 由各原作者训练、整理或发布，仅供非商业学习交流，权利归相应作者及原始素材权利方所有 |
| 游戏角色、配音、台词、头像与商标 | 权利归原游戏厂商、配音及其他相应权利方所有，按来源条款作非商业使用，Wiki 与数据站提供来源资料 |

本项目中的第三方声音模型、参考音频、角色素材及相关合成内容，**仅供非商业学习、研究与交流，严禁用于商业用途**。使用者须同时遵守具体模型卡、素材发布页与原权利方的要求。

转载、分享或二次分发相关资源时，请保留 **原模型作者、模型发布链接、原始素材出处、原许可证与版权声明**，并标注自己的修改。项目维护者仅提供插件及资源接入，模型、配音和角色素材的来源与授权应逐项查阅原始发布页。授权不明确的资源，请先向相应权利方确认使用范围。

模型发布者、图片提供站点、各游戏的来源入口及许可核验状态统一记录在第三方声明中。权利方如需更正署名、补充出处或移除资源，可通过仓库 Issue 提供对应条目及权属信息。[第三方声明](THIRD_PARTY_NOTICES.md) · [资源反馈](https://github.com/FelixMubi/antigravity-gpt-sovits-voice/issues)
