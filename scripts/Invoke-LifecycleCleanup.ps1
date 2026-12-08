<#
.SYNOPSIS
  Previews the lifecycle clean-up actions proposed by the Exploration Engine Ops Agent, in the sandbox lifecycle order (alarm at 15 days, grace of 10 days, remove access, retire, move to decommissioned).
.DESCRIPTION
  Reads the lifecycle report (GET /api/lifecycle of the local prototype, or a JSON file) and, for each
  PROPOSED action, asks ShouldProcess before "doing" it. The default run is a preview (-WhatIf).
  This script never calls any cloud API: even with -Apply it only writes what it WOULD do.
  A real version would call Microsoft Graph / Azure after an approval record exists.
.EXAMPLE
  ./Invoke-LifecycleCleanup.ps1                       # preview against http://localhost:4317
.EXAMPLE
  ./Invoke-LifecycleCleanup.ps1 -Path ./report.json   # preview from a saved report
.EXAMPLE
  ./Invoke-LifecycleCleanup.ps1 -Apply -ApprovalReference CHG-1234   # still simulated, no cloud calls
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param(
    [string]$ApiUrl = 'http://localhost:4317/api/lifecycle',
    [string]$Path,
    [switch]$Apply,
    [string]$ApprovalReference
)

# Default is a preview. -Apply is required to leave WhatIf mode, and it needs an approval reference.
if (-not $Apply) {
    $WhatIfPreference = $true
}
elseif (-not $ApprovalReference) {
    throw 'With -Apply you must pass -ApprovalReference (ticket or change id of the human approval).'
}

if ($Path) {
    $report = Get-Content -Raw -LiteralPath $Path | ConvertFrom-Json
}
else {
    $report = Invoke-RestMethod -Uri $ApiUrl -Method Get
}

Write-Output "Lifecycle report for $($report.today): $($report.summary.expiring) expiring, $($report.summary.expired) expired, $($report.summary.inactive_members) inactive members"

# Sandbox lifecycle sequence, in order: expiry tag -> alarm (15 days before) -> grace (10 days)
# -> remove access -> retire -> move to the decommissioned management group.
foreach ($item in ($report.stages | Sort-Object days_left)) {
    $target = "$($item.prototype_id) $($item.name)"
    switch ($item.stage) {
        'active' {
            Write-Output "stage active: $target expires $($item.expires_on), nothing to do yet"
        }
        'expiry_warning' {
            if ($PSCmdlet.ShouldProcess($target, "alarm: notify owner $($item.owner), expires in $($item.days_left) day(s)")) {
                Write-Output "would notify owner $($item.owner): $target expires $($item.expires_on) [simulated]"
            }
        }
        'grace' {
            if ($PSCmdlet.ShouldProcess($target, "grace period: expired $(-$item.days_left) day(s) ago, owner can still ask for an extension")) {
                Write-Output "would keep $target in grace and remind $($item.owner) [simulated]"
            }
        }
        'access_removal_due' {
            if ($PSCmdlet.ShouldProcess($target, "step 1: remove role assignments and group membership for $(@($item.members).Count) member(s)")) {
                Write-Output "would remove access for $target [simulated]"
            }
            if ($PSCmdlet.ShouldProcess($target, 'step 2: retire the workspace after snapshot and retention')) {
                Write-Output "would retire $target [simulated]"
            }
            if ($PSCmdlet.ShouldProcess($target, 'step 3: if it has its own subscription, move that subscription to the decommissioned management group')) {
                Write-Output "would move the subscription of $target to decommissioned, if it has one [simulated]"
            }
        }
    }
}

foreach ($user in $report.inactive_members) {
    $groups = @($user.groups) -join ', '
    if ($PSCmdlet.ShouldProcess($user.email, "remove access from $groups (inactive $($user.days_inactive) days)")) {
        Write-Output "would remove access: $($user.email) from $groups [simulated]"
    }
}
