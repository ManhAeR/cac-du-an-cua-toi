Add-Type -AssemblyName System.Windows.Forms
$asm = [Reflection.Assembly]::LoadFrom((Join-Path $PSScriptRoot 'ClaudeShutdown.exe'))
$type = $asm.GetType('MainForm')
$form = [Activator]::CreateInstance($type, $true)
$BF = [Reflection.BindingFlags]'Instance,NonPublic,Public'
function F($n) { $type.GetField($n, $BF).GetValue($form) }
function Btn($text) { $script:all | Where-Object { $_ -is [Windows.Forms.Button] -and $_.Text -eq $text } | Select-Object -First 1 }
function Walk($c) { foreach ($x in $c.Controls) { $x; Walk $x } }
function Pump { 1..5 | ForEach-Object { [Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 100 } }
$fails = 0
function Check($name, $ok) { if ($ok) { "ok   $name" } else { "FAIL $name"; $script:fails++ } }

try {
  $form.Show(); Pump
  $script:all = @(Walk $form)
  $tabs = $all | Where-Object { $_ -is [Windows.Forms.TabControl] }
  Check 'có 2 tab, đúng tên' ($tabs.TabPages.Count -eq 2 -and $tabs.TabPages[1].Text -eq 'Hẹn giờ tắt máy dành cho Claude Code')
  Check 'icon tab được nạp' ($tabs.ImageList.Images.Count -eq 2 -and $tabs.TabPages[0].ImageIndex -eq 0 -and $tabs.TabPages[1].ImageIndex -eq 1)

  # 1. Nút chọn chế độ
  $rbAfter = F 'rbAfter'; $rbAt = F 'rbAt'
  $rbAt.PerformClick(); Pump
  Check 'chọn "vào lúc" thì bỏ chọn "sau"' ($rbAt.Checked -and -not $rbAfter.Checked)
  (F 'nMinutes').Value = 5; Pump
  Check 'đổi số phút thì tự chuyển về "sau"' ($rbAfter.Checked -and -not $rbAt.Checked)
  (F 'dtAt').Value = [DateTime]::Now.AddHours(3); Pump
  Check 'đổi giờ thì tự chuyển về "vào lúc"' ($rbAt.Checked -and -not $rbAfter.Checked)

  # 2. Hẹn giờ "vào lúc" (+3 giờ) rồi hủy
  (Btn 'Bắt đầu hẹn giờ').PerformClick(); Pump
  $nt = F 'normalTarget'
  Check 'hẹn theo "vào lúc" (~3 giờ nữa)' ($nt -and [Math]::Abs(($nt - [DateTime]::Now).TotalMinutes - 180) -lt 2)
  Check 'nhãn đếm ngược' ((F 'lblNormal').Text -like 'Máy sẽ tắt lúc*còn 2:5*' -or (F 'lblNormal').Text -like 'Máy sẽ tắt lúc*còn 3:00*')
  (Btn 'Hủy hẹn giờ').PerformClick(); Pump
  Check 'hủy hẹn giờ' (-not (F 'normalTarget') -and (F 'lblNormal').Text -eq 'Đã hủy hẹn giờ.')

  # 3. Tab Claude: theo dõi rồi dừng (không có hẹn giờ thường nên không hỏi xác nhận)
  if (F 'lvSessions') {
    $tabs.SelectedIndex = 1; Pump
    $start = Btn 'Bắt đầu theo dõi'; $stop = Btn 'Dừng theo dõi / Hủy tắt máy'
    Check 'ban đầu: Bắt đầu bật, Dừng tắt' ($start.Enabled -and -not $stop.Enabled)
    $start.PerformClick(); Pump
    Check 'đang theo dõi: nút đổi trạng thái' ((F 'monitoring') -and -not $start.Enabled -and $stop.Enabled)
    Check 'phiên này đang làm -> "Claude đang làm việc…"' ((F 'lblClaude').Text -eq 'Claude đang làm việc…')
    Check 'danh sách phiên có dữ liệu' ((F 'lvSessions').Items.Count -ge 1)
    $stop.PerformClick(); Pump
    Check 'dừng theo dõi' (-not (F 'monitoring') -and $start.Enabled -and -not $stop.Enabled -and (F 'lblClaude').Text -eq 'Đã dừng theo dõi.')
  } else { 'skip tab Claude (máy không có Claude)' }
} finally {
  $form.Dispose()
  shutdown.exe /a 2>$null; "cleanup: shutdown /a exit=$LASTEXITCODE (1116 = không còn lịch nào)"
}
"fails=$fails"
