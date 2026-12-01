# 开发测试与验证记录

**Antigravity Koe** 当前版本为 `1.8.1`，面向 Windows 10/11 x64。最近验证日期为 **2026-12-01**。机器可读记录见发布摘要。[release-verification.json](release-verification.json) · [release-info.json](release-info.json) · [返回项目首页](README.md)

## 本地构建与回归测试

在 Windows PowerShell 中编译原生助手，再将 `VOICE_TEST_PYTHON` 指向已安装 GPT-SoVITS 依赖的 Python。

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\build_windows_helper.ps1
$env:VOICE_TEST_PYTHON = 'C:\path\to\GPT-SoVITS\runtime\python.exe'
$env:PYTHONDONTWRITEBYTECODE = '1'
npm test
```

测试基于 Node.js `22+` 的内置运行器，部分用例调用 Python。原生测试会枚举输入设备、播放静音 WAV，并检查长路径、暂停、继续与停止。原生助手缺失时，对应用例会跳过。

预览安装计划可使用下面的命令。

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\Install.ps1 -CheckOnly
node scripts/install.mjs --project-dir .\preview-project --plugin-dir .\preview-plugin --dry-run
```

## 实测环境

| 项目 | 配置 |
|---|---|
| 系统 | Windows 11 x64，Build `26200` |
| Antigravity | `2.36.0` |
| Node.js | `24.22.1` |
| GPT-SoVITS | `GPT-SoVITS-v2pro-20250604-nvidia50.7z` |
| Python / PyTorch | `3.9.13` / `2.7.0+cu128` |
| GPU | NVIDIA GeForce RTX 5070 Ti Laptop GPU，CUDA |

推理测试使用本机测试声线。新安装的声线配置为空，由使用者在面板中选择角色。

## Windows 验证结果

| 验证项 | 方法 | 结果 |
|---|---|---|
| 自动化回归 | 编译原生助手后运行完整套件 | **95 项通过**，0 失败，0 跳过 |
| 中文朗读副本 | 覆盖会话清理、分句合并、排队、试听接口与最终合成载荷 | 英文、复杂公式、代码块、行内代码、表格与网址静默跳过，空语音不启动合成或打断播放，数字与常用单位正常朗读 |
| 中文朗读实机合成与播放 | 使用官方 SDK、真实 GPT-SoVITS 与本机测试模型，分别调用试听接口及追加隔离会话回复 | 最终载荷均为纯中文，两段 WAV 分别为 2.52 秒 / 161324 字节、4.44 秒 / 284204 字节，Windows 原生播放完成；纯代码与外语回复的新增合成请求数为 0 |
| 空声线库安装 | 在隔离目录运行正式 `Install.ps1`，复用真实 Python 依赖，使用空模型引擎目录夹具 | `voices` 为空，`default_voice` 为空，角色模型下载量为 0，插件与 Sidecar 均启用 |
| 空声线库首次运行 | 使用官方 Sidecar SDK 启动安装后的插件 | 0 个已安装角色，0 种声线，0 个下载任务，可浏览 2275 张角色卡片，开启服务时提示先选择角色 |
| 角色头像 | 校对全目录标识，逐张解码并检查缓存与出处，测试离线读取 | 2275 项均有来源状态，2056 张有效 WebP，219 项缺少可靠图片来源，13 款游戏均有缓存 |
| 实际界面截图 | Chrome 中操作官方 SDK 托管的插件页面，使用空声线库和独立演示数据 | 已保存模型管理、语音设置和我的声音三张截图，控制台检查通过 |
| 安装分发与回滚 | 运行安装器与已有回归用例 | 文档、图标与截图复制完整，保留用户配置，文件冲突时恢复原插件与运行文件 |
| 正式宿主更新 | 通过正式安装器更新本机插件至 1.8.1 | 插件与 Sidecar 均启用，现有声线配置通过比对，本机朗读语言已切换为纯中文 |
| GitHub 公开安装 | 从公开 main 下载安装入口，再由引导脚本下载完整源码 ZIP，安装到隔离目录 | 1.8.1 安装成功，声线库与默认角色均为空，角色模型下载量为 0；本轮复用真实 Python 依赖 |
| 旧版组件升级 | 设置迁移与废弃文件清理回归 | 保留已选声线与会话绑定，清理旧语音输入配置及已移除的原生组件 |

README 截图由 Windows 上的隔离 Sidecar 环境生成。模型管理以崩坏：星穹铁道作为默认浏览示例。三张截图均使用空声线库，语音服务关闭，语音设置展示纯中文过滤说明。

新安装默认使用纯中文。已有安装沿用用户保存的语言选项，可在“语音设置 → 朗读语言”切换。纯中文通过本地规则生成朗读副本，自动识别和日语模式按各自语言处理正文。

## 已有宿主集成基线（2026-11-30）

以下项目已在同一台 Windows 11 实机验证。

| 验证项 | 结果 |
|---|---|
| 正式宿主加载 | 插件注册 `SIDEBAR` 与 `AUX_PANE` 两个视图，用户已确认左侧“语音伴侣”入口可见 |
| 既有声线合成 | 使用真实引擎与本地测试模型，合成 2.88 秒、184364 字节 WAV，并通过 Windows 助手播放 |
| 正式宿主更新后播放 | 正式安装器更新到 1.7.0，插件与 Sidecar 启用，合成并播放 4.24 秒中文 WAV，角色模型下载量为 0 |
| 面板试听与会话绑定 | 绑定本地验证会话，面板试听生成并播放声音，结束后返回就绪状态 |
| 长路径播放 | 原始及拼接 WAV 在短路径与 141 / 144 字符路径均成功播放，当前回归继续覆盖中文与空格路径、暂停、继续和停止 |
| GitHub 公开安装入口 | 按 README 从公开 main 分支拉取源码 ZIP，安装 1.7.0 并启用插件与 Sidecar，角色模型下载量为 0 |
| GitHub README 展示 | 项目图标、4 个徽章与 3 张实际界面截图均加载成功 |
| 运行中更新与回滚 | 安装器临时停用插件、等待助手退出后覆盖更新，再重新启用，构造冲突时回滚通过 |
| 独立 Node.js 准备 | 从官方渠道下载 `24.22.1`，插件使用该独立运行时启动 |
| 模型下载与校验 | 已使用公开模型验证下载、试音校验与入库 |
| 进程管理 | 跨进程文件锁正常，按身份核对 TTS 进程归属，Sidecar 退出后清理自有推理进程 |
| 语音输入移除 | 旧语音输入接口返回 `404`，播报与个人声音参考录制入口保留 |

## 待验证事项

| 项目 | 当前状态 |
|---|---|
| 真实麦克风录音与个人克隆听感 | 录制、导入、辅助转写与快速克隆流程已实现，真实 3–10 秒人声录制和克隆效果待实机验收 |
| 全新机器的完整引擎下载与解压 | 引擎直链和完整性信息已核对，本轮复用已有 Python / 引擎，完整 8.84 GB 下载及解压流程待无引擎机器验收 |
| 缺失角色头像 | 219 项暂缺可靠来源，逐项记录在 `assets/character-portraits/coverage.json` |
| 第三方资源逐项许可 | 来源、原作者署名与非商业使用要求已整理，完整的逐图、逐模型授权核验仍待完成 |

## 维护时的兼容与分发检查

插件标识 `voice-companion`、Sidecar 标识 `voice-companion/voice_panel` 与现有 `voices.json` 结构被宿主配置及本机安装引用，迭代时需保留兼容性。

1. 新增或删除分发文件时，同步 `scripts/install.mjs` 与分发回归用例。
2. 确认 `.runtime/`、`.backups/`、`bin/`、下载缓存、模型权重、音频及个人路径均留在本地，提交中的 `voices.json` 保持空默认值。
3. 执行安装预览与完整回归，核对 README 引用的本地图标、截图和文档。
4. 同步 GitHub 后复验远程安装入口、公开页面和图片链接。

## 角色头像维护

头像按完整角色目录逐项检查，缓存为 96 × 96 WebP，每张不超过 8 KB。来源与缺图原因见索引和覆盖清单。运行时可直接读取随包图片。

```powershell
python -m pip install Pillow pillow-avif-plugin
python -B manager/portraits.py --project . cache
```

重建会复用已通过尺寸、格式和解码检查的缓存。修改已有图片来源或裁剪参数后，增加 `--refresh` 参数以重新生成缓存。新增来源时更新 `assets/character-portraits/index.json`，并同步 `manager/portraits.py` 的图片域名白名单。提交前核对 `coverage.json`，检查缺图条目及出处说明。
