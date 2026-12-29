# Windows App Certification Kit: the same technical checks the Store runs on a package.
$kit = 'C:\Program Files (x86)\Windows Kits\10\App Certification Kit\appcert.exe'
if (-not (Test-Path $kit)) { Write-Host 'No certification kit on this machine'; exit 1 }
$report = Join-Path (Get-Location) 'shots\certification.xml'
& $kit reset | Out-Null
& $kit test -appxpackagepath (Join-Path (Get-Location) 'dist\test-signed.appx') -reportoutputpath $report
if (-not (Test-Path $report)) { Write-Host 'No report'; exit 1 }
[xml]$x = Get-Content $report
Write-Host "Overall: $($x.REPORT.OVERALL_RESULT)"
$x.SelectNodes('//TEST') | ForEach-Object {
  $r = $_.RESULT.InnerText.Trim(); $o = $_.OPTIONAL
  Write-Host "$r  $($_.NAME) (optional: $o)"
  if ($r -ne 'PASS') { $_.SelectNodes('.//MESSAGE') | Select-Object -First 8 | ForEach-Object { Write-Host "     $($_.TEXT)" } }
}
$failed = @($x.SelectNodes('//TEST') | Where-Object { $_.RESULT.InnerText.Trim() -eq 'FAIL' -and $_.OPTIONAL -ne 'TRUE' })
exit [int]($failed.Count -gt 0)
