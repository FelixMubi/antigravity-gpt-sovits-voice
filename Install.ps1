param(
    [string]$Repository = 'https://github.com/FelixMubi/antigravity-gpt-sovits-voice',
    [string]$Ref = 'main',
    [string]$SourceDirectory,
    [string]$GptRoot,
    [string]$Runtime,
    [string]$NodePath,
    [string]$ProjectDirectory = (Join-Path $env:USERPROFILE '.gemini\antigravity\scratch\agy-voice-companion'),
    [string]$PluginDirectory = (Join-Path $env:USERPROFILE '.gemini\config\plugins\voice-companion'),
    [switch]$CheckOnly
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
[Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)
$utf8 = New-Object Text.UTF8Encoding($false)
$cache = Join-Path $env:LOCALAPPDATA 'AntigravityVoice'
$nodeVersion = '24.22.1'
$nodeArchive = "node-v$nodeVersion-win-x64.zip"
$nodeHash = 'd2046d28c2c3dcd211ac5145c0bf30e2047ef9dfb306693c8c6e2eccd8b95fa5'
$engineArchive = 'GPT-SoVITS-v2pro-20250604-nvidia50.7z'
$engineHash = '97b4edcd451c42357db7e26e6c1c877ca5d85144fe97beaff6d7005d35bee008'
$engineUrl = "https://huggingface.co/lj1995/GPT-SoVITS-windows-package/resolve/main/$engineArchive"

function Get-Download([string]$Url, [string]$File, [string]$Hash) {
    if ((Test-Path -LiteralPath $File) -and (!$Hash -or (Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash -eq $Hash)) { return }
    New-Item -ItemType Directory -Path (Split-Path -Parent $File) -Force | Out-Null
    $partial = "$File.partial"
    Write-Host "Downloading $Url"
    & "$env:SystemRoot\System32\curl.exe" --fail --location --retry 3 --connect-timeout 30 --continue-at - --output $partial $Url
    if ($LASTEXITCODE -ne 0) { throw "Download failed. Run the same command to resume: $File" }
    if ($Hash -and (Get-FileHash -LiteralPath $partial -Algorithm SHA256).Hash -ne $Hash) {
        Remove-Item -LiteralPath $partial -Force
        throw "SHA256 mismatch. Run the installer again to download a fresh copy: $File"
    }
    Move-Item -LiteralPath $partial -Destination $File -Force
}

function Set-HostEnabled([Nullable[bool]]$PluginEnabled, [Nullable[bool]]$SidecarEnabled) {
    $configFile = Join-Path (Split-Path -Parent (Split-Path -Parent $PluginDirectory)) 'config.json'
    $config = [pscustomobject]@{}
    if (Test-Path -LiteralPath $configFile) { $config = [IO.File]::ReadAllText($configFile, $utf8) | ConvertFrom-Json }
    foreach ($section in @('plugins', 'sidecars')) {
        if (!$config.PSObject.Properties[$section]) { $config | Add-Member NoteProperty $section ([pscustomobject]@{}) }
    }
    foreach ($entry in @(@('plugins', 'voice-companion', $PluginEnabled), @('sidecars', 'voice-companion/voice_panel', $SidecarEnabled))) {
        $group = $config.($entry[0])
        if (!$group.PSObject.Properties[$entry[1]]) { $group | Add-Member NoteProperty $entry[1] ([pscustomobject]@{}) }
        if ($null -eq $entry[2]) { $group.($entry[1]).PSObject.Properties.Remove('enabled') }
        else { $group.($entry[1]) | Add-Member NoteProperty enabled ([bool]$entry[2]) -Force }
    }
    New-Item -ItemType Directory -Path (Split-Path -Parent $configFile) -Force | Out-Null
    $temporary = "$configFile.voice-$PID.tmp"
    [IO.File]::WriteAllText($temporary, ($config | ConvertTo-Json -Depth 100), $utf8)
    Move-Item -LiteralPath $temporary -Destination $configFile -Force
}

function Wait-InstalledHelpers {
    $helperFile = [IO.Path]::GetFullPath((Join-Path $ProjectDirectory 'bin\windows_voice_helper.exe'))
    $ttsScript = [regex]::Escape([IO.Path]::GetFullPath((Join-Path $ProjectDirectory 'scripts\tts_runtime.py')))
    $deadline = [DateTime]::UtcNow.AddSeconds(30)
    do {
        $running = @(Get-CimInstance Win32_Process -Filter "Name='windows_voice_helper.exe' OR Name='python.exe'" | Where-Object {
            $_.ExecutablePath -eq $helperFile -or ($_.Name -eq 'python.exe' -and $_.CommandLine -match $ttsScript)
        })
        if (!$running.Count) { return }
        Start-Sleep -Milliseconds 500
    } while ([DateTime]::UtcNow -lt $deadline)
    throw 'The installed voice helpers are still stopping. Run the installer again after they exit.'
}

if (!$SourceDirectory -and (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'plugin.json'))) { $SourceDirectory = $PSScriptRoot }
if (!$GptRoot) {
    $configPath = Join-Path $ProjectDirectory 'configs\voices.json'
    if (Test-Path -LiteralPath $configPath) {
        $prior = [IO.File]::ReadAllText($configPath, $utf8) | ConvertFrom-Json
        $GptRoot = $prior.gpt_sovits_root
        if (!$Runtime) { $Runtime = $prior.gpt_sovits_runtime }
    }
}
if (!$GptRoot) {
    $candidates = @($env:GPT_SOVITS_ROOT, (Join-Path $env:USERPROFILE 'Apps\GPT-SoVITS'), (Join-Path $env:USERPROFILE 'AI\GPT-SoVITS'), 'D:\AI\GPT-SoVITS')
    $GptRoot = $candidates | Where-Object { $_ -and (Test-Path -LiteralPath (Join-Path $_ 'api_v2.py')) } | Select-Object -First 1
}
if (!$GptRoot) { $GptRoot = Join-Path $env:USERPROFILE 'Apps\GPT-SoVITS' }
if (!$Runtime) { $Runtime = Join-Path $GptRoot 'runtime' }
if (!$NodePath) {
    $nodeCommand = Get-Command node.exe -ErrorAction SilentlyContinue
    if ($nodeCommand) { $NodePath = $nodeCommand.Source }
}
if ($NodePath) {
    $version = & $NodePath --version
    if ($LASTEXITCODE -ne 0 -or $version -notmatch '^v(\d+)\.' -or [int]$Matches[1] -lt 22) { $NodePath = $null }
}
if (!$NodePath) { $NodePath = Join-Path $cache "node\node-v$nodeVersion-win-x64\node.exe" }

if ($CheckOnly) {
    [pscustomobject]@{ source = $SourceDirectory; node = $NodePath; nodeAvailable = (Test-Path -LiteralPath $NodePath); gptRoot = $GptRoot;
        engineAvailable = (Test-Path -LiteralPath (Join-Path $GptRoot 'api_v2.py')); runtime = $Runtime;
        engineDownloadBytes = 8835144925; project = $ProjectDirectory; plugin = $PluginDirectory; modelDownloads = 0 } | ConvertTo-Json
    exit 0
}
if (![Environment]::Is64BitOperatingSystem) { throw 'Windows x64 is required.' }
New-Item -ItemType Directory -Path $cache -Force | Out-Null
$lockPath = Join-Path $cache 'install.lock'
try { $installLock = [IO.File]::Open($lockPath, 'OpenOrCreate', 'ReadWrite', 'None') }
catch { throw 'Another voice companion installation is running.' }
$disabled = $false
$installed = $false
$previousPluginEnabled = $null
$previousSidecarEnabled = $null
try {
    if (!$SourceDirectory) {
        if ($Repository -notmatch '^https://github\.com/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+?)(?:\.git)?/?$') { throw 'Expected a GitHub repository URL.' }
        $owner = $Matches[1]; $repositoryName = $Matches[2]
        if ($Ref -notmatch '^[A-Za-z0-9_./-]+$' -or $Ref.Contains('..')) { throw 'Invalid source ref.' }
        $sourceStage = Join-Path $cache ('source-' + [Guid]::NewGuid().ToString('N'))
        New-Item -ItemType Directory -Path $sourceStage | Out-Null
        $zip = Join-Path $sourceStage 'source.zip'
        Get-Download "https://codeload.github.com/$owner/$repositoryName/zip/$Ref" $zip ''
        Expand-Archive -LiteralPath $zip -DestinationPath (Join-Path $sourceStage 'unpacked')
        $roots = @(Get-ChildItem -LiteralPath (Join-Path $sourceStage 'unpacked') -Directory | Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'plugin.json') })
        if ($roots.Count -ne 1) { throw 'The repository archive must contain one plugin root.' }
        $SourceDirectory = $roots[0].FullName
    }
    if (!(Test-Path -LiteralPath $NodePath)) {
        $nodeZip = Join-Path $cache $nodeArchive
        Get-Download "https://nodejs.org/dist/v$nodeVersion/$nodeArchive" $nodeZip $nodeHash
        Expand-Archive -LiteralPath $nodeZip -DestinationPath (Join-Path $cache 'node') -Force
    }
    if (!(Test-Path -LiteralPath (Join-Path $GptRoot 'api_v2.py'))) {
        if (Test-Path -LiteralPath $GptRoot) { throw "The engine destination already contains other files: $GptRoot" }
        Write-Host 'Installing the verified GPT-SoVITS Windows bundle (8.84 GB download).'
        $archive = Join-Path $cache $engineArchive
        Get-Download $engineUrl $archive $engineHash
        $extractor = Join-Path $cache '7zr-26.04.exe'
        Get-Download 'https://github.com/ip7z/7zip/releases/download/26.04/7zr.exe' $extractor '256feca8e274e5da655e2a284fabafd9f554365eb164862089dacd4e8276d282'
        $engineStage = Join-Path (Split-Path -Parent $GptRoot) ('.gpt-sovits-stage-' + [Guid]::NewGuid().ToString('N'))
        New-Item -ItemType Directory -Path $engineStage -Force | Out-Null
        & $extractor x $archive "-o$engineStage" -y -bb0 -bsp0
        if ($LASTEXITCODE -ne 0) { throw "Engine extraction failed: $engineStage" }
        $engineCandidates = @($engineStage) + @(Get-ChildItem -LiteralPath $engineStage -Directory | Select-Object -ExpandProperty FullName)
        $engineSource = @($engineCandidates | Where-Object { Test-Path -LiteralPath (Join-Path $_ 'api_v2.py') })
        if ($engineSource.Count -ne 1) { throw 'Could not locate api_v2.py in the engine archive.' }
        $resolvedSource = [IO.Path]::GetFullPath($engineSource[0])
        $resolvedStage = [IO.Path]::GetFullPath($engineStage)
        $resolvedTarget = [IO.Path]::GetFullPath($GptRoot)
        if (!$resolvedSource.StartsWith($resolvedStage, [StringComparison]::OrdinalIgnoreCase) -or (Split-Path -Parent $resolvedTarget) -ne (Split-Path -Parent $resolvedStage)) { throw 'Unexpected engine move paths.' }
        Move-Item -LiteralPath $resolvedSource -Destination $resolvedTarget
    }
    $hostConfigPath = Join-Path (Split-Path -Parent (Split-Path -Parent $PluginDirectory)) 'config.json'
    if (Test-Path -LiteralPath $hostConfigPath) {
        $hostConfig = [IO.File]::ReadAllText($hostConfigPath, $utf8) | ConvertFrom-Json
        $previousPluginEnabled = $hostConfig.plugins.'voice-companion'.enabled
        $previousSidecarEnabled = $hostConfig.sidecars.'voice-companion/voice_panel'.enabled
    }
    Set-HostEnabled $false $false
    $disabled = $true
    Wait-InstalledHelpers
    $setupArgs = @((Join-Path $SourceDirectory 'scripts\setup.mjs'), '--gpt-root', $GptRoot, '--runtime', $Runtime, '--project-dir', $ProjectDirectory, '--plugin-dir', $PluginDirectory)
    $setupOutput = & $NodePath @setupArgs
    if ($LASTEXITCODE -ne 0) { throw 'Plugin setup failed.' }
    $setupResult = ($setupOutput -join [Environment]::NewLine) | ConvertFrom-Json
    if (!$setupResult.ok) { throw 'Plugin setup did not complete.' }
    Set-HostEnabled $true $true
    $installed = $true
    [pscustomobject]@{ ok = $true; plugin = $PluginDirectory; project = $ProjectDirectory; node = $NodePath; modelDownloads = 0;
        nextStep = 'Open Voice Companion > Model Management, then choose and download a voice.';
        entry = 'Antigravity sidebar > Voice Companion, or Customizations > Installed > Voice Companion' } | ConvertTo-Json
}
finally {
    if ($disabled -and !$installed) { Set-HostEnabled $previousPluginEnabled $previousSidecarEnabled }
    $installLock.Dispose()
}
