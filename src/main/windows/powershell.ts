import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Command } from '../../shared/types'

/**
 * The PowerShell side of the Windows executor.
 *
 * Every call — the probe, one frame, one action — is one Windows PowerShell
 * 5.1 process, which ships with Windows 10 and 11. Input goes through
 * `SendInput` in a small C# type compiled once with Add-Type and cached as a
 * DLL in the temp folder; a changed helper is a new hash, so a stale DLL is
 * never loaded. The frame is captured with GDI's `CopyFromScreen` in the
 * same kind of process. Both processes call Init() first, which makes the
 * process per-monitor DPI aware, so the frame, the virtual-screen size and
 * SendInput's coordinates all live in physical pixels — one coordinate space.
 *
 * Scripts are pure ASCII and are written to a temporary .ps1 file, passed to
 * powershell.exe with -File: no shell, no quoting of the script, no length
 * limit on the command line. The only values that cross into C# are numbers
 * and base64, so a typed string cannot be read as code.
 */

export interface ProbeInfo {
  /** The session the probe process ran in — 0 is a service session. */
  session: number
  /** The virtual screen's top-left corner, in physical pixels. */
  origin: { x: number; y: number }
  /** The virtual screen's size — every monitor, in physical pixels. */
  size: { width: number; height: number }
  /** The Windows PowerShell version found, e.g. "5.1.22621.4249". */
  version: string
}

/** One input call, already parsed and rounded — what the script will do. */
export type InputCall =
  | { kind: 'move'; x: number; y: number }
  | { kind: 'click'; x: number; y: number; button: string; times: number }
  | { kind: 'drag'; x1: number; y1: number; x2: number; y2: number }
  | { kind: 'scroll'; x: number; y: number; dx: number; dy: number }
  | { kind: 'type'; text: string }
  | { kind: 'key'; mods: string; key: string }
  | { kind: 'release' }

/**
 * The C# helper. Written for the C# 5 compiler that Windows PowerShell's
 * Add-Type uses, and without a single backslash: it travels inside a
 * PowerShell here-string, and no escape is meant to be read twice.
 */
const HELPER_SOURCE = `using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace HarnessLab
{
  public static class WindowsInput
  {
    [StructLayout(LayoutKind.Sequential)]
    struct MOUSEINPUT
    {
      public int dx;
      public int dy;
      public uint mouseData;
      public uint dwFlags;
      public uint time;
      public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct KEYBDINPUT
    {
      public ushort wVk;
      public ushort wScan;
      public uint dwFlags;
      public uint time;
      public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Explicit)]
    struct INPUTUNION
    {
      [FieldOffset(0)] public MOUSEINPUT mi;
      [FieldOffset(0)] public KEYBDINPUT ki;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct INPUT
    {
      public uint type;
      public INPUTUNION u;
    }

    const uint INPUT_MOUSE = 0;
    const uint INPUT_KEYBOARD = 1;
    const uint KEYEVENTF_EXTENDEDKEY = 0x0001;
    const uint KEYEVENTF_KEYUP = 0x0002;
    const uint KEYEVENTF_UNICODE = 0x0004;
    const uint MOUSEEVENTF_MOVE = 0x0001;
    const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
    const uint MOUSEEVENTF_LEFTUP = 0x0004;
    const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
    const uint MOUSEEVENTF_RIGHTUP = 0x0010;
    const uint MOUSEEVENTF_MIDDLEDOWN = 0x0020;
    const uint MOUSEEVENTF_MIDDLEUP = 0x0040;
    const uint MOUSEEVENTF_WHEEL = 0x0800;
    const uint MOUSEEVENTF_HWHEEL = 0x1000;
    const uint MOUSEEVENTF_VIRTUALDESK = 0x4000;
    const uint MOUSEEVENTF_ABSOLUTE = 0x8000;

    [DllImport("user32.dll", SetLastError = true)]
    static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

    [DllImport("user32.dll")]
    static extern int GetSystemMetrics(int index);

    [DllImport("user32.dll")]
    static extern bool SetProcessDpiAwarenessContext(IntPtr value);

    [DllImport("user32.dll")]
    static extern bool SetProcessDPIAware();

    [DllImport("user32.dll")]
    static extern short VkKeyScan(char ch);

    static bool aware = false;

    public static void Init()
    {
      if (aware) return;
      aware = true;
      try
      {
        if (!SetProcessDpiAwarenessContext(new IntPtr(-4))) SetProcessDPIAware();
      }
      catch (EntryPointNotFoundException)
      {
        SetProcessDPIAware();
      }
    }

    static void Send(INPUT[] batch)
    {
      if (batch.Length == 0) return;
      uint sent = SendInput((uint)batch.Length, batch, Marshal.SizeOf(typeof(INPUT)));
      if (sent == 0)
      {
        int err = Marshal.GetLastWin32Error();
        throw new InvalidOperationException("SendInput was refused (error " + err + "). The desktop may be in a session this process cannot reach, or an elevated window is on top.");
      }
    }

    static int Norm(int value, int origin, int size)
    {
      if (size <= 1) return 0;
      double n = (double)(value - origin) * 65535.0 / (double)(size - 1);
      if (n < 0) n = 0;
      if (n > 65535) n = 65535;
      return (int)Math.Round(n);
    }

    static INPUT Mouse(uint flags, int dx, int dy, uint data)
    {
      INPUT i = new INPUT();
      i.type = INPUT_MOUSE;
      i.u.mi.dx = dx;
      i.u.mi.dy = dy;
      i.u.mi.mouseData = data;
      i.u.mi.dwFlags = flags;
      return i;
    }

    static INPUT MoveTo(int x, int y)
    {
      int vx = GetSystemMetrics(76);
      int vy = GetSystemMetrics(77);
      int vw = GetSystemMetrics(78);
      int vh = GetSystemMetrics(79);
      return Mouse(MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK, Norm(x, vx, vw), Norm(y, vy, vh), 0);
    }

    static uint Down(string button)
    {
      if (button == "right") return MOUSEEVENTF_RIGHTDOWN;
      if (button == "middle") return MOUSEEVENTF_MIDDLEDOWN;
      return MOUSEEVENTF_LEFTDOWN;
    }

    static uint Up(string button)
    {
      if (button == "right") return MOUSEEVENTF_RIGHTUP;
      if (button == "middle") return MOUSEEVENTF_MIDDLEUP;
      return MOUSEEVENTF_LEFTUP;
    }

    public static void Move(int x, int y)
    {
      INPUT[] b = new INPUT[1];
      b[0] = MoveTo(x, y);
      Send(b);
    }

    public static void Click(int x, int y, string button, int times)
    {
      if (times < 1) times = 1;
      INPUT[] b = new INPUT[2 + times * 2];
      int at = 0;
      b[at] = MoveTo(x, y);
      at = at + 1;
      uint down = Down(button);
      uint up = Up(button);
      int i;
      for (i = 0; i < times; i++)
      {
        b[at] = Mouse(down, 0, 0, 0);
        at = at + 1;
        b[at] = Mouse(up, 0, 0, 0);
        at = at + 1;
      }
      Send(b);
    }

    public static void Drag(int x1, int y1, int x2, int y2)
    {
      int steps = 8;
      int i;
      for (i = 0; i <= steps; i++)
      {
        int x = x1 + (x2 - x1) * i / steps;
        int y = y1 + (y2 - y1) * i / steps;
        INPUT[] b = new INPUT[i == 0 ? 2 : 1];
        b[0] = MoveTo(x, y);
        if (i == 0) b[1] = Mouse(MOUSEEVENTF_LEFTDOWN, 0, 0, 0);
        Send(b);
        Thread.Sleep(12);
      }
      INPUT[] up = new INPUT[1];
      up[0] = Mouse(MOUSEEVENTF_LEFTUP, 0, 0, 0);
      Send(up);
    }

    public static void Scroll(int x, int y, int dx, int dy)
    {
      int wheels = Math.Abs(dy);
      int sideways = Math.Abs(dx);
      INPUT[] b = new INPUT[1 + wheels + sideways];
      int at = 0;
      b[at] = MoveTo(x, y);
      at = at + 1;
      int i;
      for (i = 0; i < wheels; i++)
      {
        uint data = 120;
        if (dy > 0) data = unchecked((uint)(-120));
        b[at] = Mouse(MOUSEEVENTF_WHEEL, 0, 0, data);
        at = at + 1;
      }
      for (i = 0; i < sideways; i++)
      {
        uint data = 120;
        if (dx < 0) data = unchecked((uint)(-120));
        b[at] = Mouse(MOUSEEVENTF_HWHEEL, 0, 0, data);
        at = at + 1;
      }
      Send(b);
    }

    static uint Extended(int vk, uint flags)
    {
      bool ext = vk == 0x21 || vk == 0x22 || vk == 0x23 || vk == 0x24 || vk == 0x25 || vk == 0x26 || vk == 0x27 || vk == 0x28 || vk == 0x2D || vk == 0x2E || vk == 0x5B || vk == 0x5C || vk == 0x5D;
      if (ext) return flags | KEYEVENTF_EXTENDEDKEY;
      return flags;
    }

    static INPUT KeyInput(ushort vk, ushort scan, uint flags)
    {
      INPUT i = new INPUT();
      i.type = INPUT_KEYBOARD;
      i.u.ki.wVk = vk;
      i.u.ki.wScan = scan;
      i.u.ki.dwFlags = flags;
      return i;
    }

    static int VkFor(string key, ref bool shift)
    {
      string k = key.ToLowerInvariant();
      if (k == "enter" || k == "return") return 0x0D;
      if (k == "esc" || k == "escape") return 0x1B;
      if (k == "tab") return 0x09;
      if (k == "space") return 0x20;
      if (k == "backspace") return 0x08;
      if (k == "delete" || k == "del") return 0x2E;
      if (k == "insert") return 0x2D;
      if (k == "up") return 0x26;
      if (k == "down") return 0x28;
      if (k == "left") return 0x25;
      if (k == "right") return 0x27;
      if (k == "home") return 0x24;
      if (k == "end") return 0x23;
      if (k == "pageup") return 0x21;
      if (k == "pagedown") return 0x22;
      if (k == "minus") return 0xBD;
      if (k == "plus") return 0xBB;
      if (k == "comma") return 0xBC;
      if (k == "period" || k == "dot") return 0xBE;
      if (k == "slash") return 0xBF;
      if (k == "printscreen") return 0x2C;
      if (k.Length >= 2 && k[0] == 'f')
      {
        int n = 0;
        if (int.TryParse(k.Substring(1), out n) && n >= 1 && n <= 12) return 0x70 + (n - 1);
      }
      if (key.Length == 1)
      {
        short v = VkKeyScan(key[0]);
        if (v != -1)
        {
          if (((v >> 8) & 1) != 0) shift = true;
          return v & 0xFF;
        }
      }
      throw new ArgumentException("unknown key: " + key);
    }

    public static void Key(string mods, string key)
    {
      string[] names = mods.Split(new char[] { ',' }, StringSplitOptions.RemoveEmptyEntries);
      int[] modVk = new int[names.Length + 1];
      int n = 0;
      int i;
      for (i = 0; i < names.Length; i++)
      {
        string m = names[i].Trim().ToLowerInvariant();
        int vk = 0;
        if (m == "ctrl" || m == "control") vk = 0xA2;
        else if (m == "shift") vk = 0xA0;
        else if (m == "alt" || m == "option") vk = 0xA4;
        else if (m == "win" || m == "super" || m == "meta" || m == "cmd") vk = 0x5B;
        if (vk == 0) throw new ArgumentException("unknown modifier: " + m);
        modVk[n] = vk;
        n = n + 1;
      }
      bool needShift = false;
      int code = VkFor(key, ref needShift);
      bool hasShift = false;
      for (i = 0; i < n; i++) if (modVk[i] == 0xA0) hasShift = true;
      if (needShift && !hasShift)
      {
        modVk[n] = 0xA0;
        n = n + 1;
      }
      INPUT[] b = new INPUT[n * 2 + 2];
      int at = 0;
      for (i = 0; i < n; i++)
      {
        int vk = modVk[i];
        b[at] = KeyInput((ushort)vk, 0, Extended(vk, 0));
        at = at + 1;
      }
      b[at] = KeyInput((ushort)code, 0, Extended(code, 0));
      at = at + 1;
      b[at] = KeyInput((ushort)code, 0, Extended(code, KEYEVENTF_KEYUP));
      at = at + 1;
      for (i = n - 1; i >= 0; i--)
      {
        int vk = modVk[i];
        b[at] = KeyInput((ushort)vk, 0, Extended(vk, KEYEVENTF_KEYUP));
        at = at + 1;
      }
      Send(b);
    }

    public static void TypeText(string base64)
    {
      string text = Encoding.UTF8.GetString(Convert.FromBase64String(base64));
      int i;
      for (i = 0; i < text.Length; i++)
      {
        char ch = text[i];
        if (ch == (char)10 || ch == (char)13)
        {
          INPUT[] enter = new INPUT[2];
          enter[0] = KeyInput((ushort)0x0D, 0, Extended(0x0D, 0));
          enter[1] = KeyInput((ushort)0x0D, 0, Extended(0x0D, KEYEVENTF_KEYUP));
          Send(enter);
          continue;
        }
        INPUT[] pair = new INPUT[2];
        pair[0] = KeyInput(0, (ushort)ch, KEYEVENTF_UNICODE);
        pair[1] = KeyInput(0, (ushort)ch, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP);
        Send(pair);
      }
    }

    public static void Release()
    {
      int[] vks = new int[] { 0xA2, 0xA3, 0xA0, 0xA1, 0xA4, 0xA5, 0x5B, 0x5C };
      INPUT[] b = new INPUT[vks.Length + 3];
      int at = 0;
      int i;
      for (i = 0; i < vks.Length; i++)
      {
        int vk = vks[i];
        b[at] = KeyInput((ushort)vk, 0, Extended(vk, KEYEVENTF_KEYUP));
        at = at + 1;
      }
      b[at] = Mouse(MOUSEEVENTF_LEFTUP, 0, 0, 0);
      at = at + 1;
      b[at] = Mouse(MOUSEEVENTF_RIGHTUP, 0, 0, 0);
      at = at + 1;
      b[at] = Mouse(MOUSEEVENTF_MIDDLEUP, 0, 0, 0);
      at = at + 1;
      Send(b);
    }
  }
}`

/** A literal PowerShell string: single quotes, doubled inside. */
function psString(text: string): string {
  return `'${text.replace(/'/g, "''")}'`
}

/**
 * The cached helper DLL: its name carries a hash of the source, so changing
 * the helper compiles a new file instead of loading the old type.
 */
export function helperDll(): string {
  const hash = createHash('sha1').update(HELPER_SOURCE).digest('hex').slice(0, 12)
  return join(tmpdir(), `harness-lab-win-input-${hash}.dll`)
}

/**
 * The lines every script starts with: stop on the first error, write UTF-8 to
 * stdout and stderr, and a marker the test runner's fake PowerShell reads.
 */
function head(marker: string): string[] {
  return [
    `$ErrorActionPreference = 'Stop'`,
    `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8`,
    `# ${marker}`
  ]
}

/** Load the cached helper when there is one, else compile it once and load it from disk. */
function loadHelper(dll: string): string[] {
  return [
    `$helper = ${psString(dll)}`,
    `$source = @'`,
    HELPER_SOURCE,
    `'@`,
    `$loaded = $false`,
    `if (Test-Path -LiteralPath $helper) {`,
    `  try { Add-Type -Path $helper; $loaded = $true } catch { $loaded = $false }`,
    `}`,
    `if (-not $loaded) {`,
    `  try {`,
    `    $fresh = $helper + '.new'`,
    `    if (Test-Path -LiteralPath $fresh) { Remove-Item -LiteralPath $fresh -Force }`,
    `    Add-Type -TypeDefinition $source -OutputAssembly $fresh`,
    `    Move-Item -LiteralPath $fresh -Destination $helper -Force`,
    `    Add-Type -Path $helper`,
    `  } catch {`,
    `    Add-Type -TypeDefinition $source`,
    `  }`,
    `}`,
    `[HarnessLab.WindowsInput]::Init()`
  ]
}

/**
 * The probe: the session, the virtual screen in physical pixels, the
 * PowerShell version — and one no-op SendInput move to where the pointer
 * already is, so the check proves input answers before a run relies on it.
 * The move's outcome is a line of its own, so a refused SendInput leaves the
 * probe's own facts readable.
 */
export function probeScript(dll: string): string {
  return [
    ...head('harness-probe'),
    `Add-Type -AssemblyName System.Windows.Forms`,
    ...loadHelper(dll),
    `$b = [System.Windows.Forms.SystemInformation]::VirtualScreen`,
    `$session = [System.Diagnostics.Process]::GetCurrentProcess().SessionId`,
    `Write-Output ("PROBE {0} {1},{2} {3},{4} {5}" -f $session, $b.X, $b.Y, $b.Width, $b.Height, $PSVersionTable.PSVersion.ToString())`,
    `try {`,
    `  $pos = [System.Windows.Forms.Cursor]::Position`,
    `  [HarnessLab.WindowsInput]::Move($pos.X, $pos.Y)`,
    `  Write-Output "INPUT ok"`,
    `} catch {`,
    `  $e = $_.Exception`,
    `  if ($e.InnerException) { $e = $e.InnerException }`,
    `  Write-Output ("INPUT refused: " + $e.Message)`,
    `}`
  ].join('\n')
}

/** Read the probe's single PROBE line: `PROBE session originX,originY width,height version`. */
export function parseProbe(text: string): ProbeInfo | null {
  const match = /^PROBE\s+(-?\d+)\s+(-?\d+),(-?\d+)\s+(\d+),(\d+)\s+(\S+)/m.exec(text)
  if (!match) return null
  return {
    session: Number(match[1]),
    origin: { x: Number(match[2]), y: Number(match[3]) },
    size: { width: Number(match[4]), height: Number(match[5]) },
    version: match[6] ?? ''
  }
}

/** The helper's refusal line, when it wrote one: `INPUT refused: <why>`. */
export function parseRefusal(text: string): string | null {
  const match = /^INPUT refused:\s*(.*)$/m.exec(text)
  if (!match) return null
  return (match[1] ?? '').trim() || 'SendInput was refused'
}

/** What the probe's no-op move found: `INPUT ok`, or `INPUT refused: <why>`. */
export function parseInput(text: string): { ok: boolean; detail: string } | null {
  const refused = parseRefusal(text)
  if (refused !== null) return { ok: false, detail: refused }
  if (/^INPUT ok\s*$/m.test(text)) return { ok: true, detail: 'SendInput answered' }
  return null
}

/** One frame of the virtual screen, in physical pixels, written to `path` as a PNG. */
export function captureScript(dll: string, path: string): string {
  return [
    ...head(`harness-capture ${path}`),
    `Add-Type -AssemblyName System.Windows.Forms`,
    `Add-Type -AssemblyName System.Drawing`,
    ...loadHelper(dll),
    `$b = [System.Windows.Forms.SystemInformation]::VirtualScreen`,
    `$bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height`,
    `$g = [System.Drawing.Graphics]::FromImage($bmp)`,
    `$g.CopyFromScreen($b.X, $b.Y, 0, 0, $bmp.Size)`,
    `$out = ${psString(path)}`,
    `$bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)`,
    `$g.Dispose()`,
    `$bmp.Dispose()`,
    `Write-Output ("CAPTURE {0} {1}" -f $b.Width, $b.Height)`
  ].join('\n')
}

function whole(value: number): number {
  return Math.round(Number.isFinite(value) ? value : 0)
}

/**
 * Split a chord like `ctrl+shift+t` into its modifiers and its key. A
 * modifier this does not know is passed through, and the helper names it in
 * its error instead of the chord being silently dropped.
 */
export function parseChord(keys: string): InputCall | null {
  const text = keys.trim()
  if (text === '') return null
  const parts = text
    .split('+')
    .map((part) => part.trim())
    .filter((part) => part !== '')
  // `ctrl++` is ctrl and the plus key: the split loses the plus itself.
  if (text.endsWith('++')) parts.push('plus')
  if (parts.length === 0) return null

  const key = parts[parts.length - 1] ?? ''
  const mods: string[] = []
  for (let i = 0; i < parts.length - 1; i += 1) {
    const part = (parts[i] ?? '').toLowerCase()
    if (part === 'ctrl' || part === 'control') mods.push('ctrl')
    else if (part === 'shift') mods.push('shift')
    else if (part === 'alt' || part === 'option') mods.push('alt')
    else if (part === 'win' || part === 'super' || part === 'meta' || part === 'cmd' || part === 'command') {
      mods.push('win')
    } else mods.push(part)
  }
  return { kind: 'key', mods: mods.join(','), key }
}

/** The input call a command means, or null when it is not an input call. */
export function inputCall(cmd: Command): InputCall | null {
  switch (cmd.verb) {
    case 'move':
      return { kind: 'move', x: whole(cmd.x), y: whole(cmd.y) }
    case 'click':
      return {
        kind: 'click',
        x: whole(cmd.x),
        y: whole(cmd.y),
        button: cmd.button ?? 'left',
        times: Math.max(1, whole(cmd.times ?? 1))
      }
    case 'double':
      return { kind: 'click', x: whole(cmd.x), y: whole(cmd.y), button: 'left', times: 2 }
    case 'drag':
      return {
        kind: 'drag',
        x1: whole(cmd.x1),
        y1: whole(cmd.y1),
        x2: whole(cmd.x2),
        y2: whole(cmd.y2)
      }
    case 'scroll':
      return { kind: 'scroll', x: whole(cmd.x), y: whole(cmd.y), dx: whole(cmd.dx), dy: whole(cmd.dy) }
    case 'type':
      return { kind: 'type', text: cmd.text }
    case 'key':
      return parseChord(cmd.keys)
    case 'release':
      return { kind: 'release' }
    default:
      return null
  }
}

/**
 * The one SendInput call a script makes, with its values as literals.
 *
 * The call sits in a try/catch that prints `INPUT ok` or
 * `INPUT refused: <why>` — the reason reaches the step's note in the
 * helper's own words, not buried in a PowerShell error record.
 */
export function actScript(dll: string, call: InputCall): string {
  const lines = [...head(`harness-act ${call.kind}`), ...loadHelper(dll)]
  const helper = '[HarnessLab.WindowsInput]::'
  let run = ''
  switch (call.kind) {
    case 'move':
      run = `${helper}Move(${call.x}, ${call.y})`
      break
    case 'click':
      run = `${helper}Click(${call.x}, ${call.y}, ${psString(call.button)}, ${call.times})`
      break
    case 'drag':
      run = `${helper}Drag(${call.x1}, ${call.y1}, ${call.x2}, ${call.y2})`
      break
    case 'scroll':
      run = `${helper}Scroll(${call.x}, ${call.y}, ${call.dx}, ${call.dy})`
      break
    case 'type':
      run = `${helper}TypeText(${psString(Buffer.from(call.text, 'utf8').toString('base64'))})`
      break
    case 'key':
      run = `${helper}Key(${psString(call.mods)}, ${psString(call.key)})`
      break
    case 'release':
      run = `${helper}Release()`
      break
  }
  return [
    ...lines,
    `try {`,
    `  ${run}`,
    `  Write-Output "INPUT ok"`,
    `} catch {`,
    `  $e = $_.Exception`,
    `  if ($e.InnerException) { $e = $e.InnerException }`,
    `  Write-Output ("INPUT refused: " + $e.Message)`,
    `}`
  ].join('\n')
}
