# Runs a program on its own invisible desktop, drives its window, closes it. Steps, separated by `;`:
# wait MS, move X Y, click X Y, text WORD, vk KEYCODE, shot FILE.png. Places are in points inside the window.
param([string]$Exe, [string]$Arguments, [string]$Steps)
Add-Type -ReferencedAssemblies System.Drawing @"
using System; using System.Text; using System.Threading; using System.Drawing; using System.Runtime.InteropServices;
public class H {
 [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr CreateDesktopW(string n, IntPtr a, IntPtr b, uint f, uint acc, IntPtr s);
 [DllImport("user32.dll")] static extern bool SetThreadDesktop(IntPtr d);
 [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr d);
 delegate bool F(IntPtr h, IntPtr p);
 [DllImport("user32.dll")] static extern bool EnumDesktopWindows(IntPtr d, F f, IntPtr p);
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassNameW(IntPtr h, StringBuilder s, int n);
 [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
 [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h, IntPtr dc, uint f);
 [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r);
 [DllImport("user32.dll")] static extern bool PostMessageW(IntPtr h, uint m, IntPtr w, IntPtr l);
 [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
 [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr h);
 [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct SI { public int cb; public string a, desk, title; public int x,y,w,h,cx,cy,fill,flags; public short show, r2; public IntPtr r3, i, o, e; }
 [StructLayout(LayoutKind.Sequential)] struct PI { public IntPtr p, t; public int pid, tid; }
 public struct R { public int L,T,Ri,B; }
 [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CreateProcessW(string app, StringBuilder cmd, IntPtr a, IntPtr b, bool inh, uint f, IntPtr env, string dir, ref SI si, out PI pi);
 [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
 [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr h, out uint c);
 [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr h, uint c);
 static IntPtr h; static double k;
 static IntPtr Pt(string x, string y) { return (IntPtr)(((int)(double.Parse(y)*k) << 16) | ((int)(double.Parse(x)*k) & 0xffff)); }
 static void Send(uint m, long w, IntPtr l) { PostMessageW(h, m, (IntPtr)w, l); Thread.Sleep(40); }
 static void Work(string exe, string args, string steps) {
  IntPtr d = CreateDesktopW("BloodTest", IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, IntPtr.Zero);
  if (d == IntPtr.Zero || !SetThreadDesktop(d)) { Console.WriteLine("no desktop " + Marshal.GetLastWin32Error()); return; }
  SetThreadDpiAwarenessContext((IntPtr)(-4));
  var si = new SI(); si.cb = Marshal.SizeOf(typeof(SI)); si.desk = "WinSta0\\BloodTest"; PI pi;
  if (!CreateProcessW(null, new StringBuilder("\"" + exe + "\" " + args), IntPtr.Zero, IntPtr.Zero, false, 0, IntPtr.Zero, null, ref si, out pi)) { Console.WriteLine("no start " + Marshal.GetLastWin32Error()); return; }
  for (int n = 0; n < 40 && h == IntPtr.Zero; n++) { Thread.Sleep(250); EnumDesktopWindows(d, (w, p) => { var s = new StringBuilder(100); GetClassNameW(w, s, 100); if (s.ToString() == "BloodUiWindowClass") h = w; return true; }, IntPtr.Zero); }
  if (h == IntPtr.Zero) { Console.WriteLine("no window"); TerminateProcess(pi.p, 9); return; }
  k = GetDpiForWindow(h) / 96.0; Console.WriteLine("minimized at start: " + IsIconic(h) + ", scale " + k);
  foreach (var s in (steps + ";wait 200;close").Split(';')) { var a = s.Trim().Split(' ');
   if (a[0] == "wait") Thread.Sleep(int.Parse(a[1]));
   else if (a[0] == "move") Send(0x200, 0, Pt(a[1], a[2]));
   else if (a[0] == "click") { Send(0x200, 0, Pt(a[1], a[2])); Send(0x201, 1, Pt(a[1], a[2])); Send(0x202, 0, Pt(a[1], a[2])); }
   else if (a[0] == "text") foreach (char c in a[1]) Send(0x102, c, (IntPtr)1);
   else if (a[0] == "vk") { Send(0x100, int.Parse(a[1]), (IntPtr)1); Send(0x101, int.Parse(a[1]), (IntPtr)1); }
   else if (a[0] == "close") Send(0x10, 0, IntPtr.Zero);
   else if (a[0] == "shot") { R r; GetWindowRect(h, out r); using (var b = new Bitmap(r.Ri-r.L, r.B-r.T)) { using (var g = Graphics.FromImage(b)) { var dc = g.GetHdc(); PrintWindow(h, dc, 2); g.ReleaseHdc(dc); } b.Save(a[1]); Console.WriteLine(a[1] + " " + b.Width + "x" + b.Height); } }
  }
  if (WaitForSingleObject(pi.p, 20000) != 0) { Console.WriteLine("still running after 20 s"); TerminateProcess(pi.p, 9); }
  uint code; GetExitCodeProcess(pi.p, out code); Console.WriteLine("exit " + code); CloseDesktop(d);
 }
 public static void Run(string e, string a, string s) { var t = new Thread(() => { try { Work(e, a, s); } catch (Exception x) { Console.WriteLine(x); } }); t.Start(); t.Join(); }
}
"@
[H]::Run($Exe, $Arguments, $Steps)
