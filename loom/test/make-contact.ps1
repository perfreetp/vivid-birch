Add-Type -AssemblyName System.Drawing
$dir = 'D:\ccfb\runs\45635\workspace\loom\test'
$nums = 9..16
$tw = 470; $th = 376; $labelH = 26
$cols = 2; $rows = 4
$sheet = New-Object System.Drawing.Bitmap(($cols * $tw), ($rows * ($th + $labelH)))
$g = [System.Drawing.Graphics]::FromImage($sheet)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.Clear([System.Drawing.Color]::FromArgb(18, 22, 28))
$font = New-Object System.Drawing.Font('Microsoft YaHei', 13, [System.Drawing.FontStyle]::Bold)
$brush = [System.Drawing.Brushes]::Gold
for ($k = 0; $k -lt $nums.Count; $k++) {
  $n = $nums[$k]
  $file = Join-Path $dir ("seq-pick-{0:D2}.png" -f $n)
  $img = [System.Drawing.Image]::FromFile($file)
  $col = $k % $cols; $row = [math]::Floor($k / $cols)
  $x = $col * $tw; $y = $row * ($th + $labelH)
  # 裁剪舞台区域（去掉右侧面板）
  $dstRect = New-Object System.Drawing.Rectangle($x, ($y + $labelH), $tw, $th)
  $srcRect = New-Object System.Drawing.Rectangle(0, 0, 1248, 1000)
  $g.DrawImage($img, $dstRect, $srcRect, [System.Drawing.GraphicsUnit]::Pixel)
  $g.DrawString(("第 {0} 纬（切斜纹后第 {1} 步）" -f $n, ($n - 8)), $font, $brush, ($x + 8), ($y + 4))
  $img.Dispose()
}
$out = Join-Path $dir 'seq-contact.png'
$sheet.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $sheet.Dispose()
Write-Output "SAVED $out"
