# 安装、更新与排障指南

**Antigravity Koe**（插件名称：**语音伴侣**）面向 Windows 10/11 x64。安装后的角色模型由用户在“模型管理”中按需选择和下载。快速上手与界面预览见项目首页。[返回项目首页](README.md)

## 选择安装入口

| 入口 | 适用场景 | 行为 |
|---|---|---|
| `Install.ps1` / `Install.cmd` | 自动安装或更新 | 复用本机环境，缺失时准备独立 Node.js 与官方 GPT-SoVITS Windows 整合包，部署并启用插件 |
| `scripts/setup.mjs` | 已准备好引擎、Python 与 Node.js `22+` | 校验依赖，写入本机路径，编译原生助手并部署插件 |

两个入口均以空声线库完成新安装。升级已有安装时会沿用原声线配置。

## Windows 自动安装

### 执行流程

| 阶段 | 具体行为 |
|---|---|
| 源码定位 | 本地运行使用仓库目录，远程运行按 `-Repository` 与 `-Ref` 从 GitHub 下载源码 ZIP |
| Node.js 准备 | 优先复用 `PATH` 中 `22+` 版本的 `node.exe`，缺失时下载独立版 `24.22.1` |
| 引擎查找 | 依次检查 `-GptRoot`、已有 `voices.json`、`GPT_SOVITS_ROOT`、用户目录下的 `Apps\GPT-SoVITS` / `AI\GPT-SoVITS`、`D:\AI\GPT-SoVITS` |
| 引擎准备 | 缺失时下载官方 `GPT-SoVITS-v2pro-20250604-nvidia50.7z`，大小为 `8,835,144,925` 字节，约 `8.84 GB`，校验后通过 `7zr.exe` 解压 |
| 停用旧实例 | 临时关闭插件与 Sidecar，等待旧播放助手和 TTS 进程退出 |
| 部署与编译 | 校验 Python 依赖，配置本机路径，通过 `.NET Framework` 编译 Windows 原生助手 |
| 自动启用 | 启用插件与 Sidecar，用户打开“模型管理”选择角色 |

下载缓存位于 `%LOCALAPPDATA%\AntigravityVoice\`。网络中断后重新执行同一命令可继续下载 `.partial` 文件，完整性校验失败时会清理损坏的临时文件。

### 参数

| 参数 | 默认值 | 说明 |
|---|---|---|
| `-GptRoot` | 自动检测，缺失时为 `%USERPROFILE%\Apps\GPT-SoVITS` | 包含 `api_v2.py` 的引擎目录 |
| `-Runtime` | `<GptRoot>\runtime` 或已有配置 | Python 环境根目录 |
| `-NodePath` | 自动检测或独立运行时 | `22+` 版本的 `node.exe` |
| `-ProjectDirectory` | `%USERPROFILE%\.gemini\antigravity\scratch\agy-voice-companion` | 运行组件与缓存目录 |
| `-PluginDirectory` | `%USERPROFILE%\.gemini\config\plugins\voice-companion` | Antigravity 插件目录 |
| `-Repository` | 本项目 GitHub 地址 | 远程运行时使用的仓库 |
| `-Ref` | `main` | 远程分支、标签或提交引用 |
| `-SourceDirectory` | 脚本所在仓库目录 | 已解压的插件源码目录 |
| `-CheckOnly` | 关闭 | 输出环境与预计下载量，保留目标目录原状 |

先检查安装计划，再按需指定已有环境。

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\Install.ps1 -CheckOnly
powershell -NoProfile -ExecutionPolicy Bypass -File .\Install.ps1 -GptRoot 'D:\AI\GPT-SoVITS' -Runtime 'D:\AI\GPT-SoVITS\runtime'
```

### 运行环境与硬件

- Python 可位于环境根目录、`Scripts\`、`Library\bin\` 或 `bin\`，兼容官方整合包、标准 venv 与 Conda。FFmpeg 与 ffprobe 还可从系统 `PATH` 查找。
- 预检通过 `torch.cuda.is_available()` 选择 `cuda` 或 `cpu`，写入 `configs/voices.json` 的 `inference_device`。已有设备配置会沿用。
- 自动下载的整合包面向 NVIDIA CUDA 12.8。AMD、Intel 显卡或自备 CPU 环境可先准备匹配的 GPT-SoVITS 依赖，再通过 `-GptRoot` 和 `-Runtime` 指定路径。[GPT-SoVITS 官方安装说明](https://github.com/bilibili/GPT-SoVITS/blob/main/docs/cn/README.md)

## 自备环境安装

准备包含 `api_v2.py`、基础预训练模型与所需语言资源的 GPT-SoVITS 工程，以及 Python `3.9+`、FFmpeg / ffprobe 和 Node.js `22+`。更新已有插件时，先在 Antigravity 的 **Customizations → Installed** 中点击 **Disable**。

```powershell
node scripts/setup.mjs --gpt-root 'D:\AI\GPT-SoVITS' --runtime 'D:\AI\GPT-SoVITS\runtime' --dry-run
node scripts/setup.mjs --gpt-root 'D:\AI\GPT-SoVITS' --runtime 'D:\AI\GPT-SoVITS\runtime'
```

安装后回到 Antigravity 启用 **语音伴侣**，打开 **模型管理** 下载角色并试听。

| 参数 | 默认值 | 说明 |
|---|---|---|
| `--gpt-root` | 交互提示，默认 `~/Apps/GPT-SoVITS` | 引擎工程目录 |
| `--runtime` | 交互提示，默认 `<gpt-root>/runtime` | Python 环境根目录 |
| `--project-dir` | `~/.gemini/antigravity/scratch/agy-voice-companion` | 运行组件目录 |
| `--plugin-dir` | `~/.gemini/config/plugins/voice-companion` | 插件目录 |
| `--dry-run` | 关闭 | 仅预检和预览安装计划 |
| `--help` | 关闭 | 显示帮助 |

插件、运行组件、源码、引擎和 Python 环境目录需分别设置。安装器会校验目录覆盖关系。熟悉目录结构的开发者可在禁用插件后使用 `node scripts/install.mjs` 同步程序文件。

## 安装结果核对

| 检查项 | 预期结果 |
|---|---|
| `<插件目录>/plugin.json` | `name` 为 `voice-companion`，`version` 为 `1.8.1` |
| `<插件目录>/sidecars/voice_panel/sidecar.json` | `command` 为本机 Node.js 绝对路径，包含 `SIDEBAR` 与 `AUX_PANE` 两个视图 |
| `<插件目录>/sidecars/voice_panel/companion-path.json` | `projectDir` 指向实际运行组件目录 |
| `<运行组件目录>/configs/voices.json` | 本机引擎和 Python 路径已写入，新安装的 `voices` 为 `{}`，`default_voice` 为空字符串 |
| `<运行组件目录>/bin/windows_voice_helper.exe` | Windows 助手已编译 |
| `~/.gemini/config/config.json` | 插件 `voice-companion` 与 Sidecar `voice-companion/voice_panel` 的 `enabled` 均为 `true` |
| Antigravity 界面 | 左侧活动栏可打开 **语音伴侣**，模型管理可显示角色目录 |

## 数据目录与更新

| 内容 | 位置 |
|---|---|
| 角色权重、参考音频、模型索引 | 所选 GPT-SoVITS 工程目录，安装记录为 `assets/voice-companion-models.json` |
| 模型下载任务与缓存 | `<运行组件目录>/.runtime/model-manager/` |
| 角色头像缓存 | `<运行组件目录>/.runtime/portraits/` |
| 个人声音参考音频 | `<运行组件目录>/.runtime/voice-clones/` |
| 面板状态、性能记录、`tts_api.log` | 宿主 `~/.gemini/antigravity/sidecar_data/` 中对应 Sidecar 的数据目录 |
| 独立调试状态 | `<运行组件目录>/.runtime/sidecar_state/` |

再次运行 `Install.ps1` 即可更新。安装器在 `<运行组件目录>/.backups/install-<时间戳>/` 备份原插件、受影响文件与原生助手，沿用已存在的 `voices.json` 和声线 YAML。写入或编译失败时会恢复原文件与插件启用状态。

Windows 更新会就地替换插件目录中的文件，以兼容宿主的目录监听。模型管理页面可清理下载缓存，失败任务重试时会复用已完成的下载分片。

## 常见问题

| 现象 | 处理方法 |
|---|---|
| 预检提示缺少 Python 依赖 | 使用指定环境的 Python 检查 `yaml, numpy, PIL, torch, fastapi, uvicorn, soundfile, transformers, librosa`，按上游说明补齐 |
| 新安装后无法开启服务 | 先在 **模型管理** 下载角色，回到 **语音设置** 选中声线 |
| 录音立即中断或无声 | 检查默认输入设备，在 Windows 麦克风隐私设置中允许桌面应用访问 |
| 录音无法自动填写文字 | 在 Windows 语言设置中安装对应的语音组件，也可手动核对并填写录音原文 |
| `9880` 端口被占用 | 关闭外部手动运行的 GPT-SoVITS API，或修改 `voices.json` 的 `api_port` 后重新启用插件 |
| 模型下载或试音验证失败 | 在任务栏重试，并查看任务工作目录中的 `validation.log`，核对基础模型、权重版本和显存 |
| 模型首次加载较慢 | 新架构可能需要下载共用基础模型，并完成冷启动加载，可查看 `tts_api.log` |
| 回复中包含代码、英文或复杂公式 | 使用 **纯中文（推荐）**，这些内容会在朗读副本中静默跳过，数字与常用单位仍自然朗读；整段没有可朗读正文时直接略过 |
| 开启代理后回环请求异常 | 启动 Antigravity 前设置 `NO_PROXY=localhost,127.0.0.1,::1` |

推理进程管理通过启动时间与命令行确认归属。Sidecar 的宿主接口与视图机制见官方文档。[Antigravity Plugins](https://antigravity.google/docs/plugins) · [Antigravity Sidecars](https://antigravity.google/docs/sidecars/)
