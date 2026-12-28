param(
    [string]$ExePath = '',

    [Parameter(Mandatory = $true)]
    [string]$CertOutPath,

    [string]$Subject = 'CN=mLANDrop LAN Internal Publisher, O=mLANDrop LAN',

    [switch]$PrepareCertOnly,
    [switch]$InstallLocalTrust
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$now = Get-Date
$cert = Get-ChildItem -Path 'Cert:\CurrentUser\My' -CodeSigningCert |
    Where-Object {
        $_.Subject -eq $Subject -and
        $_.HasPrivateKey -and
        $_.NotAfter -gt $now.AddDays(30)
    } |
    Sort-Object NotAfter -Descending |
    Select-Object -First 1

if (-not $cert) {
    Write-Host 'Dang tao chung chi ky so noi bo LAN (hieu luc 5 nam)...'
    $cert = New-SelfSignedCertificate `
        -Type CodeSigningCert `
        -Subject $Subject `
        -FriendlyName 'mLANDrop LAN Code Signing' `
        -CertStoreLocation 'Cert:\CurrentUser\My' `
        -KeyAlgorithm RSA `
        -KeyLength 2048 `
        -HashAlgorithm SHA256 `
        -NotAfter $now.AddYears(5)
} else {
    Write-Host ("Tai su dung chung chi ky so noi bo: {0}" -f $cert.Thumbprint)
}

$certDir = Split-Path -Parent $CertOutPath
if ($certDir -and -not (Test-Path -LiteralPath $certDir)) {
    New-Item -Path $certDir -ItemType Directory -Force | Out-Null
}

# Export ONLY the public certificate (.cer) - never private key.
Export-Certificate -Cert $cert -FilePath $CertOutPath -Force | Out-Null
Write-Host ("Da xuat chung chi cong khai (.cer): {0}" -f $CertOutPath)

if ($PrepareCertOnly) {
    exit 0
}

if (-not $ExePath -or -not (Test-Path -LiteralPath $ExePath)) {
    throw "Khong tim thay file .exe de ky: $ExePath"
}

# Remove Mark of the Web (Zone.Identifier) if present.
Unblock-File -Path $ExePath -ErrorAction SilentlyContinue

# Apply Authenticode SHA-256 signature.
$sig = Set-AuthenticodeSignature `
    -FilePath $ExePath `
    -Certificate $cert `
    -HashAlgorithm SHA256

if (-not $sig -or ($sig.Status -ne 'Valid' -and $sig.Status -ne 'UnknownError')) {
    throw ("Ky so that bai: Status={0}, Message={1}" -f $sig.Status, $sig.StatusMessage)
}

if ($InstallLocalTrust) {
    try {
        Import-Certificate -FilePath $CertOutPath -CertStoreLocation 'Cert:\CurrentUser\TrustedPublisher' | Out-Null
        Import-Certificate -FilePath $CertOutPath -CertStoreLocation 'Cert:\CurrentUser\Root' | Out-Null
    } catch {
        Write-Warning ("Chua the tu dong cai chung chi vao Root tren phien nay: {0}" -f $_.Exception.Message)
    }
}

$verified = Get-AuthenticodeSignature -FilePath $ExePath
Write-Host ("Ket qua ky so: Status={0} | Thumbprint={1}" -f $verified.Status, $cert.Thumbprint)
