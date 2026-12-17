# One-time: installs the "Rasm sync" scheduled task for the current user (at logon + every hour).
param([string]$Script = 'D:\claude\Rasm-Sync\sync-rasm.ps1')
$ErrorActionPreference = 'Stop'
$act = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$Script`""
$t1 = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$t2 = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Hours 1)
$set = New-ScheduledTaskSettingsSet -StartWhenAvailable -RunOnlyIfNetworkAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 30)
Register-ScheduledTask -TaskName 'Rasm sync' -Action $act -Trigger @($t1, $t2) -Settings $set -Description 'Copies published Rasm releases from GitHub to D:\claude\Rasm-Releases' -Force | Out-Null
Start-ScheduledTask -TaskName 'Rasm sync'
Write-Host 'Rasm sync installed and started.'
