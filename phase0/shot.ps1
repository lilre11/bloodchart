# Saves a picture of this project's own window only.
param([string]$Out, [int]$MoveX = 0)
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System; using System.Runtime.InteropServices;
public class W {
 [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint f);
 [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int t, uint f);
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
 [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
 [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
 public struct R { public int L,T,Ri,B; } }
"@
# Per-monitor aware, so sizes are real pixels on a scaled display.
[void][W]::SetThreadDpiAwarenessContext([IntPtr]-4)
$p = Get-Process window -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if (-not $p) { 'no window'; exit 1 }
# 0x15: keep the size, z-order and focus.
if ($MoveX) { [void][W]::SetWindowPos($p.MainWindowHandle, [IntPtr]::Zero, $MoveX, 80, 0, 0, 0x15); Start-Sleep 2 }
$r = New-Object W+R; [void][W]::GetWindowRect($p.MainWindowHandle, [ref]$r)
$b = New-Object Drawing.Bitmap ($r.Ri-$r.L), ($r.B-$r.T); $g=[Drawing.Graphics]::FromImage($b); $dc=$g.GetHdc()
[void][W]::PrintWindow($p.MainWindowHandle, $dc, 2); $g.ReleaseHdc($dc); $b.Save($Out); "$($b.Width)x$($b.Height) pixels, $([W]::GetDpiForWindow($p.MainWindowHandle)) dpi"
