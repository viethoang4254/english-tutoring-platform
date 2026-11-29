#Requires -Version 5.1
param([Parameter(Mandatory)]$Receipt, [Parameter(Mandatory)][AllowEmptyCollection()][object[]]$History)
$ErrorActionPreference = 'Stop'
$expected = @($Receipt.migrations.PSObject.Properties)
if ($expected.Count -ne 17 -or $History.Count -ne 17) { throw 'Complete release V1-V17 metadata and history required; no automatic migrations.' }
for ($i=1; $i -le 17; $i++) {
    $files = @($expected | Where-Object { $_.Name -cmatch "^V${i}__[A-Za-z0-9_]+\.sql$" })
    $row=$History[$i-1]
    if ($files.Count -ne 1 -or [string]$row.version -cne [string]$i) { throw 'Unexpected migration version or installation order.' }
    $file=$files[0]
    if ($null -eq $file.Value -or $null -eq $row.checksum -or
        [string]$file.Value -notmatch '^-?\d+$' -or [string]$row.checksum -notmatch '^-?\d+$' -or
        $row.success -isnot [bool] -or -not $row.success -or $row.script -cne $file.Name -or
        [long]$row.checksum -ne [long]$file.Value) { throw 'Migration history/checksum mismatch.' }
}
