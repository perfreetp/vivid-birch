Add-Type -AssemblyName System.Drawing
$dir = 'D:\ccfb\runs\45635\workspace\loom\test'
$nums = 9..16
$cropX = 120; $cropY = 360; $cropW = 1000; $cropH = 420
$scale = 0.62
$tw = [int]($cropW * $scale); $th = [int]($cropH * $scale); $labelH = 24
$cols = 2; $rows = 4
$sheet = New-Object System.Drawing.Bitmap(($cols * $tw), ($rows * ($th + $labelH)))
$g = [System.Drawing.Graphics]::FromImage($sheet)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.Clear([System.Drawing.Color]::FromArgb(18, 22, 28))
$font = New-Object System.Drawing.Font('Microsoft YaHei', 12, [System.Drawing.FontStyle]::Bold)
$brush = [System.Drawing.Brushes]::Gold
for ($k = 0; $k -lt $nums.Count; $k++) {
  $n = $nums[$k]
  $file = Join-Path $dir ("seq-pick-{0:D2}.png" -f $n)
  $img = [System.Drawing.Image]::FromFile($file)
  $col = $k % $cols; $row = [math]::Floor($k / $cols)
  $x = $col * $tw; $y = $row * ($th + $labelH)
  $dstRect = New-Object System.Drawing.Rectangle($x, ($y + $labelH), $tw, $th)
  $srcRect = New-Object System.Drawing.Rectangle($cropX, $cropY, $cropW, $cropH)
  $g.DrawImage($img, $dstRect, $srcRect, [System.Drawing.GraphicsUnit]::Pixel)
  $g.DrawString(("第 {0} 纬" -f $n), $font, $brush, ($x + 6), ($y + 3))
  $img.Dispose()
}
$out = Join-Path $dir 'seq-cloth-zoom.png'
$sheet.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $sheet.Dispose()
Write-Output "SAVED $out"
