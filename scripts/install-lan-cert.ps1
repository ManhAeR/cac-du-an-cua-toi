param(
    [string]$TargetDir = $PSScriptRoot
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

Write-Host '========================================================'
Write-Host '  mLANDrop v2.5 - Cai dat tin cay & Bo chan SmartScreen'
Write-Host '========================================================'
Write-Host ''

# 1) Way 1: Unblock Mark of the Web (Zone.Identifier) for all .exe files in folder.
$exes = Get-ChildItem -Path $TargetDir -Filter 'mLANDrop*.exe' -File -ErrorAction SilentlyContinue
foreach ($exe in $exes) {
    Unblock-File -Path $exe.FullName -ErrorAction SilentlyContinue
    Write-Host ("[1/3] Da bo chan (Unblock): {0}" -f $exe.Name)
}

# 2) Way 2: Import public LAN Code Signing certificate (.cer) into Windows Trust Store.
$cerPath = Join-Path $TargetDir 'mLANDrop-LAN-Trust.cer'
if (-not (Test-Path -LiteralPath $cerPath)) {
    Write-Error "Khong tim thay file chung chi: $cerPath"
    exit 1
}

$isAdmin = ([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator
)

if ($isAdmin) {
    Write-Host '[2/3] Dang cai chung chi cho toan may (LocalMachine)...'
    Import-Certificate -FilePath $cerPath -CertStoreLocation 'Cert:\LocalMachine\Root' | Out-Null
    Import-Certificate -FilePath $cerPath -CertStoreLocation 'Cert:\LocalMachine\TrustedPublisher' | Out-Null
} else {
    Write-Host '[2/3] Dang cai chung chi cho tai khoan hien tai (CurrentUser - khong can Admin)...'
    Write-Host '      (Neu Windows hien hop thoai xac nhan chung chi, hay bam Yes)'
    Import-Certificate -FilePath $cerPath -CertStoreLocation 'Cert:\CurrentUser\TrustedPublisher' | Out-Null
    Import-Certificate -FilePath $cerPath -CertStoreLocation 'Cert:\CurrentUser\Root' | Out-Null
}

# 3) Verify Authenticode signature status on .exe files.
Write-Host '[3/3] Kiem tra chu ky so tren file .exe:'
foreach ($exe in $exes) {
    $sig = Get-AuthenticodeSignature -FilePath $exe.FullName
    Write-Host ("      {0} -> {1}" -f $exe.Name, $sig.Status)
}

Write-Host ''
Write-Host 'Hoan tat! Tu nay ban co the bam dup truc tiep vao file mLANDrop*.exe de chay.'
