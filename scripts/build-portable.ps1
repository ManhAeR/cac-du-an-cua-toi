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
    & npx.cmd electron-builder --win portable --x64
    if ($LASTEXITCODE -ne 0) {
        throw "electron-builder failed with exit code $LASTEXITCODE"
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
    Write-Host ("  ZIP:    {0} ({1} bytes / {2} MiB)" -f $zipInfo.FullName, $zipInfo.Length, $zipMb)
}
finally {
    Pop-Location
}
