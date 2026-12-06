# Asks for the machine-specific settings and secrets and writes them to heal.env.
# Secrets are typed hidden. Pressing Enter keeps the current value. Nothing is printed back.
#
#   powershell -NoProfile -File tools\setup-secrets.ps1
#
# Every value can also be passed as a parameter (used for unattended setup and testing).
param(
    [string]$LlmEndpoint,
    [string]$LlmModel,
    [string]$LlmApiKey,
    [string]$AppUsername,
    [string]$AppPassword,
    [string]$UiRoot,
    [string]$JavaHome,
    [string]$Mvn,
    [string]$MavenSettings,
    [string]$ChromeDriver,
    [switch]$NoPrompt
)

$root = Split-Path -Parent $PSScriptRoot
$file = Join-Path $root 'heal.env'

# name, question, secret?, value passed as parameter
$fields = @(
    @('HEAL_LLM_ENDPOINT',   'Yerel LLM adresi (sonu /chat/completions)',          $false, $LlmEndpoint),
    @('HEAL_LLM_MODEL',      'LLM model adi (bilmiyorsaniz bos birakin)',           $false, $LlmModel),
    @('HEAL_LLM_API_KEY',    'LLM API anahtari',                                    $true,  $LlmApiKey),
    @('APP_USERNAME',        'Test kullanicisi',                                    $false, $AppUsername),
    @('APP_PASSWORD',        'Test kullanicisinin sifresi',                         $true,  $AppPassword),
    @('HEAL_UI_ROOT',        'React (UI) projesinin klasoru',                       $false, $UiRoot),
    @('HEAL_JAVA_HOME',      'Java 17 klasoru (JAVA_HOME dogruysa bos)',            $false, $JavaHome),
    @('HEAL_MVN',            'mvn.cmd yolu (PATH''te ya da mvnw.cmd varsa bos)',     $false, $Mvn),
    @('HEAL_MAVEN_SETTINGS', 'Kurumsal settings.xml yolu (varsayilan yerdeyse bos)', $false, $MavenSettings),
    @('HEAL_CHROMEDRIVER',   'chromedriver.exe yolu (Selenium indirebiliyorsa bos)', $false, $ChromeDriver)
)

$current = @{}
if (Test-Path $file) {
    foreach ($line in Get-Content $file -Encoding UTF8) {
        if ($line -match '^\s*([A-Z_][A-Z0-9_]*)=(.*)$') { $current[$Matches[1]] = $Matches[2] }
    }
}

foreach ($field in $fields) {
    $name = $field[0]; $question = $field[1]; $secret = $field[2]; $given = $field[3]
    if ($given) { $current[$name] = $given; continue }
    if ($NoPrompt) { continue }

    $has = $current.ContainsKey($name) -and $current[$name]
    if ($secret) {
        $hint = ''
        if ($has) { $hint = ' [kayitli, Enter = degistirme]' }
        $secure = Read-Host -Prompt "$question$hint" -AsSecureString
        $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
        try { $value = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
        finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
    } else {
        $hint = ''
        if ($has) { $hint = " [$($current[$name])]" }
        $value = Read-Host -Prompt "$question$hint"
    }
    if ($value) { $current[$name] = $value.Trim() }
}

$lines = @('# Makineye ozel ayarlar ve gizli bilgiler. Git''e girmez. tools\setup-secrets.ps1 ile yazildi.')
foreach ($field in $fields) {
    $lines += "$($field[0])=$($current[$field[0]])"
}
# Keep any extra keys that were added by hand (for example HEAL_TEST_CMD).
foreach ($name in $current.Keys) {
    if (-not ($fields | Where-Object { $_[0] -eq $name })) { $lines += "$name=$($current[$name])" }
}
[IO.File]::WriteAllLines($file, $lines, (New-Object Text.UTF8Encoding($false)))

# Only the current user may read the file.
try {
    & icacls $file /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null
} catch {
    Write-Host 'Uyari: dosya izinleri daraltilamadi.'
}

$filled = ($fields | Where-Object { $current[$_[0]] } | ForEach-Object { $_[0] }) -join ', '
Write-Host "heal.env yazildi. Dolu alanlar: $filled"
Write-Host 'Kontrol icin: node tools/doctor.mjs'
