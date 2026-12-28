param(
    [switch]$SkipSign,
    [switch]$InstallLocalTrust
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $repoRoot

try {
    Write-Host 'Building renderer...'
    & npm.cmd run build:renderer
    if ($LASTEXITCODE -ne 0) {
        throw "build:renderer failed with exit code $LASTEXITCODE"
    }

    Write-Host 'Building main process...'
    & npm.cmd run build:main
    if ($LASTEXITCODE -ne 0) {
        throw "build:main failed with exit code $LASTEXITCODE"
    }

    Write-Host 'Packaging portable Windows x64 executable...'
    $prevAutoDiscover = $env:CSC_IDENTITY_AUTO_DISCOVERY
    $env:CSC_IDENTITY_AUTO_DISCOVERY = 'false'
    try {
        & npx.cmd electron-builder --win portable --x64
        if ($LASTEXITCODE -ne 0) {
            throw "electron-builder failed with exit code $LASTEXITCODE"
        }
    }
    finally {
        $env:CSC_IDENTITY_AUTO_DISCOVERY = $prevAutoDiscover
    }

    $releaseDir = Join-Path $repoRoot 'release'
    $portableExe = Get-ChildItem -Path $releaseDir -Filter '*portable*.exe' -File |
        Sort-Object LastWriteTime -Descending |
        Select-Object -First 1

    if (-not $portableExe) {
        throw "Portable executable not found in $releaseDir"
    }

    $portableDir = Join-Path $releaseDir 'mLANDrop-portable'
    if (Test-Path $portableDir) {
        Remove-Item -Path $portableDir -Recurse -Force
    }
    New-Item -Path $portableDir -ItemType Directory | Out-Null

    $targetExe = Join-Path $portableDir $portableExe.Name
    Copy-Item -Path $portableExe.FullName -Destination $targetExe -Force

    $portableFlag = Join-Path $portableDir 'portable.flag'
    New-Item -Path $portableFlag -ItemType File -Force | Out-Null

    $certPath = Join-Path $portableDir 'mLANDrop-LAN-Trust.cer'
    if (-not $SkipSign) {
        Write-Host 'Signing portable executable with internal LAN certificate...'
        $signScript = Join-Path $PSScriptRoot 'sign-lan.ps1'
        $signCliArgs = @(
            '-NoProfile',
            '-ExecutionPolicy', 'Bypass',
            '-File', $signScript,
            '-ExePath', $targetExe,
            '-CertOutPath', $certPath
        )
        if ($InstallLocalTrust) {
            $signCliArgs += '-InstallLocalTrust'
        }
        & powershell @signCliArgs
        if ($LASTEXITCODE -ne 0) {
            throw "sign-lan.ps1 failed with exit code $LASTEXITCODE"
        }

        # Copy one-click trust & unblock helper right beside the portable .exe
        $installPs1Src = Join-Path $PSScriptRoot 'install-lan-cert.ps1'
        $installPs1Dst = Join-Path $portableDir 'install-lan-cert.ps1'
        Copy-Item -Path $installPs1Src -Destination $installPs1Dst -Force

        $batPath = Join-Path $portableDir 'Cai-Chung-Chi-Tin-Cay.bat'
        $batContent = @(
            '@echo off',
            'chcp 65001 >nul',
            'powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-lan-cert.ps1" -TargetDir "%~dp0"',
            'pause'
        ) -join "`r`n"
        [System.IO.File]::WriteAllText($batPath, $batContent, [System.Text.UTF8Encoding]::new($false))
    } else {
        Unblock-File -Path $targetExe -ErrorAction SilentlyContinue
    }

    $zipPath = Join-Path $releaseDir 'mLANDrop-portable.zip'
    if (Test-Path $zipPath) {
        Remove-Item -Path $zipPath -Force
    }
    Compress-Archive -Path (Join-Path $portableDir '*') -DestinationPath $zipPath -Force

    $exeInfo = Get-Item -Path $targetExe
    $zipInfo = Get-Item -Path $zipPath
    $exeMb = [Math]::Round($exeInfo.Length / 1MB, 2)
    $zipMb = [Math]::Round($zipInfo.Length / 1MB, 2)

    Write-Host ''
    Write-Host 'Portable package ready:'
    Write-Host ("  Folder: {0}" -f $portableDir)
    Write-Host ("  EXE:    {0} ({1} bytes / {2} MiB)" -f $exeInfo.FullName, $exeInfo.Length, $exeMb)
    Write-Host ("  Flag:   {0}" -f $portableFlag)
    if (Test-Path $certPath) {
        Write-Host ("  Cert:   {0}" -f $certPath)
        Write-Host ("  Setup:  {0}" -f (Join-Path $portableDir 'Cai-Chung-Chi-Tin-Cay.bat'))
    }
    Write-Host ("  ZIP:    {0} ({1} bytes / {2} MiB)" -f $zipInfo.FullName, $zipInfo.Length, $zipMb)
}
finally {
    Pop-Location
}
