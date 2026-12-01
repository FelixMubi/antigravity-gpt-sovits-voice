<p align="center">
  <img src="assets/logo.png" width="160" height="160" alt="Antigravity Koe 猫耳少女图标">
</p>

<h1 align="center">Antigravity Koe</h1>

<p align="center">让 Antigravity 的回复，用你选择的角色声音读出来。</p>
<p align="center">Local GPT-SoVITS character voice, TTS playback &amp; voice cloning companion for Antigravity on Windows.</p>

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
  <a href="#许可证与版权声明">许可证与版权声明</a> ·
  <a href="INSTALL.md">安装与排障</a> ·
  <a href="VALIDATION.md">开发与验证</a> ·
  <a href="https://github.com/FelixMubi/antigravity-koe/issues">问题反馈</a>
</p>

**Antigravity Koe**（声 · 插件名称：**语音伴侣**）基于本机 GPT-SoVITS 合成角色语音，在侧边栏统一管理会话回复朗读、播放控制、角色声音库与个人声音克隆，面向 **Windows 10/11 x64** 开发。

**新安装从空声线库开始。** 角色模型由你在“模型管理”中按需选择、下载并验证后再用于朗读。

**插件自有代码采用 MIT License；接入的第三方声音模型、参考音频与角色素材仅供非商业学习交流，严禁商用。** 使用与转载须遵守原作者许可并保留完整出处。[许可证与版权声明](#许可证与版权声明) · [第三方声明](THIRD_PARTY_NOTICES.md)

## 能做什么

| 功能 | 使用方式 |
|---|---|
| 按会话朗读 | 绑定需要播报的会话，自动朗读后续 AI 回复，也可一键新建专属语音会话 |
| 控制播放节奏 | 支持完整或简短播报，可暂停、继续、停止本段，提供自适应、尽快播放与整段缓冲三种策略 |
| 管理角色模型 | 按角色、游戏、参考语言筛选，查看预计下载量，支持批量下载、失败续传重试与删除 |
| 纯净中文朗读 | 默认纯中文模式，自动跳过代码块、行内代码、表格、网址、英文与复杂公式，数字和常用单位自然朗读；也可切换自动识别或日语 |
| 克隆个人声音 | 在“我的声音”录制或导入参考音频，核对文本后在本地完成零样本快速克隆 |
| 查看本机性能 | 记录合成耗时、音频时长与模型加载时间，方便按本机实测速度调整播放缓冲 |

## 界面预览

以下为 **1.8.1 版 Windows 插件的实际运行界面**（基于 Antigravity 官方 Sidecar SDK 独立演示环境截取）。截图展示默认空声线库状态，语音服务未开启。

模型管理以 **崩坏：星穹铁道** 为浏览示例。卡片中的角色形象、声音模型与原始语音权利归各自作者与游戏厂商所有，点击“模型来源”可查看原始发布页。[第三方声明](THIRD_PARTY_NOTICES.md)

<table>
  <tr>
    <th width="50%">模型管理 · 筛选与按需下载</th>
    <th width="50%">语音设置 · 中文朗读与播放控制</th>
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

随插件发布的目录快照覆盖 **13 款作品、2275 个角色条目**（含可用角色、NPC 及不同形态声线）：

| 作品 | 角色条目 | 已缓存头像 |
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

插件内置 **2056 张离线角色缩略图**；其余 **219 项**因暂缺可核实的对应图片而使用角色名占位。图片来源、裁剪参数与缺图原因均公开可查，合成效果取决于具体模型权重、参考音频与本机硬件。[头像来源索引](assets/character-portraits/index.json) · [缓存覆盖清单](assets/character-portraits/coverage.json)

## 快速安装

### 交给本地 AI 安装

将下面这段提示发给可操作本机终端的 AI 编码助手：

```text
请将 https://github.com/FelixMubi/antigravity-koe
安装到我这台 Windows 电脑的 Antigravity 中。
先阅读 README.md 和 INSTALL.md，运行 Install.ps1 -CheckOnly 检查环境，
再执行安装并确认插件与 Sidecar 已启用。
安装完成后引导我打开“模型管理”，由我自己选择和下载角色模型。
```

### 在 PowerShell 中安装

复制以下命令到 PowerShell 执行，脚本会自动拉取源码并完成环境准备与插件启用：

```powershell
$installer = Join-Path $env:TEMP 'antigravity-koe-install.ps1'
Invoke-WebRequest -Uri 'https://raw.githubusercontent.com/FelixMubi/antigravity-koe/main/Install.ps1' -OutFile $installer
powershell -NoProfile -ExecutionPolicy Bypass -File $installer
```

若已下载源码到本地，双击根目录的 **Install.cmd**，或在仓库目录运行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\Install.ps1
```

安装器优先复用本机已有的 Node.js 与 GPT-SoVITS 环境，编译 Windows 原生播放与录音助手，并自动启用插件与 Sidecar。本机缺少推理引擎时会自动下载约 **8.84 GB** 的官方 NVIDIA 整合包；其他显卡或自备环境配置见[安装与排障指南](INSTALL.md)。

### 首次使用

1. 打开 Antigravity 左侧活动栏的 **语音伴侣**（也可在 **Customizations → Installed → 语音伴侣** 查看）。
2. 进入 **模型管理**，按作品、角色或参考语言筛选，确认下载量后点击 **下载**；试音校验通过后自动加入声线列表。
3. 回到 **语音设置** 选中角色声线，点击 **开启服务**，就绪后可点击 **试听当前声线**。
4. 在 **播报会话** 中绑定当前对话或勾选已有对话，后续新回复即会自动朗读。

## 环境要求

| 项目 | 要求 |
|---|---|
| 系统 | Windows 10/11 x64 |
| Antigravity | 支持 Plugins 与 Sidecar，当前实测版本为 `2.36.0` |
| Node.js | `22+`（缺失时安装器可自动准备独立运行时） |
| GPT-SoVITS | 包含 `api_v2.py`、基础预训练模型与所需语言资源的引擎环境 |
| Python 与音频工具 | Python `3.9+` 及 GPT-SoVITS 依赖、FFmpeg / ffprobe（可复用官方整合包） |
| 原生助手 | 系统自带 `.NET Framework 4.8`；录制参考音频需开启桌面应用麦克风权限 |

## 更新、数据与排障

重新运行安装命令即可完成更新。安装器会自动备份受影响文件，并保留已下载声线与本机配置。模型权重保存在所选 GPT-SoVITS 工程目录中，下载缓存、面板设置与运行日志均保存在本地。

| 文档 | 内容 |
|---|---|
| [安装与排障指南](INSTALL.md) | 自定义路径、安装核对、数据目录、更新回滚、端口与代理排障 |
| [开发与验证记录](VALIDATION.md) | 本地构建、回归测试命令、Windows 实机结果与待验证事项 |
| [第三方声明](THIRD_PARTY_NOTICES.md) | 引擎、模型、参考素材、头像来源与逐项许可核验状态 |

## 参与开发

在已准备 GPT-SoVITS Python 依赖的 Windows 环境中运行构建与回归测试（请将 Python 路径替换为本机实际位置）：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\build_windows_helper.ps1
$env:VOICE_TEST_PYTHON = 'C:\path\to\GPT-SoVITS\runtime\python.exe'
$env:PYTHONDONTWRITEBYTECODE = '1'
npm test
```

欢迎通过 [Issue](https://github.com/FelixMubi/antigravity-koe/issues) 反馈可复现的问题，请附上插件版本、系统、引擎与显卡信息、复现步骤及已脱敏日志。项目基于 [GPT-SoVITS](https://github.com/bilibili/GPT-SoVITS) 与 [Antigravity Sidecars](https://antigravity.google/docs/sidecars/) 接口构建。

## 许可证与版权声明

| 内容范围 | 版权归属与使用条件 |
|---|---|
| 本项目自有插件代码、安装脚本与原生助手源码 | 采用 [MIT License](LICENSE)（版权署名为 `Copyright (c) 2026 Antigravity GPT-SoVITS Voice contributors`），保留许可证与版权声明即可使用、修改、分发及商用 |
| GPT-SoVITS 推理引擎 | 由 [bilibili/GPT-SoVITS](https://github.com/bilibili/GPT-SoVITS) 及其贡献者提供，遵循上游 MIT 许可证（本仓库不打包引擎本体） |
| 第三方声音模型与参考音频 | 权利归各模型原作者及原始素材权利方所有，**仅供非商业学习、研究与交流，严禁商用** |
| 游戏角色、配音、台词、头像与商标 | 权利归原游戏厂商、配音演员及相关权利方所有，按来源站点条款作非商业展示与索引 |

第三方内容遵循其原有许可证，具体资源须同时遵守对应模型卡、素材发布页与原权利方的授权条件。转载、分享或二次分发相关资源时，请完整保留**原模型作者、模型发布链接、原始素材出处、原许可证与版权声明**，并注明修改内容；授权边界不明确时，请先向相应权利方确认。

本仓库仅分发插件源码、安装脚本、公开资源索引、离线角色缩略图与界面截图；推理引擎、基础模型与角色权重均由用户在本地按需准备。各模型与头像来源及核验状态见 [第三方声明](THIRD_PARTY_NOTICES.md)，权利方如需更正署名或移除索引条目可通过 [资源反馈](https://github.com/FelixMubi/antigravity-koe/issues) 联系维护者。
