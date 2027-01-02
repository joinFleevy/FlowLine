using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;

namespace FlowlineWatcher
{
    internal static class Program
    {
        private const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
        private const int SW_MINIMIZE = 6;
        private const int SW_RESTORE = 9;
        private const uint MONITOR_DEFAULTTONEAREST = 2;

        private const int GWL_STYLE = -16;
        private const long WS_CAPTION = 0x00C00000L;
        private const long WS_THICKFRAME = 0x00040000L;
        private const long WS_SYSMENU = 0x00080000L;
        private const uint SWP_NOSIZE = 0x0001;
        private const uint SWP_NOMOVE = 0x0002;
        private const uint SWP_NOZORDER = 0x0004;
        private const uint SWP_NOACTIVATE = 0x0010;
        private const uint SWP_FRAMECHANGED = 0x0020;

        private static readonly object StdoutLock = new object();
        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer();

        private static readonly HashSet<string> ChromiumBrowsers = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "chrome.exe", "msedge.exe", "brave.exe", "opera.exe", "vivaldi.exe", "arc.exe"
        };

        private static readonly HashSet<string> FirefoxBrowsers = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "firefox.exe", "zen.exe", "waterfox.exe", "librewolf.exe"
        };

        private static readonly string[] IncognitoMarkers = new string[]
        {
            "inprivate",
            "incognito",
            "private browsing",
            "navigation priv\u00e9e",
            "private window"
        };

        private static readonly KeyValuePair<string, string>[] TitleDomainHints = new KeyValuePair<string, string>[]
        {
            new KeyValuePair<string, string>("youtube", "youtube.com"),
            new KeyValuePair<string, string>("github", "github.com"),
            new KeyValuePair<string, string>("gitlab", "gitlab.com"),
            new KeyValuePair<string, string>("stack overflow", "stackoverflow.com"),
            new KeyValuePair<string, string>("reddit", "reddit.com"),
            new KeyValuePair<string, string>("twitter", "x.com"),
            new KeyValuePair<string, string>(" / x", "x.com"),
            new KeyValuePair<string, string>("instagram", "instagram.com"),
            new KeyValuePair<string, string>("tiktok", "tiktok.com"),
            new KeyValuePair<string, string>("facebook", "facebook.com"),
            new KeyValuePair<string, string>("linkedin", "linkedin.com"),
            new KeyValuePair<string, string>("netflix", "netflix.com"),
            new KeyValuePair<string, string>("twitch", "twitch.tv"),
            new KeyValuePair<string, string>("chatgpt", "chatgpt.com"),
            new KeyValuePair<string, string>("claude", "claude.ai"),
            new KeyValuePair<string, string>("gemini", "gemini.google.com"),
            new KeyValuePair<string, string>("gmail", "mail.google.com"),
            new KeyValuePair<string, string>("google docs", "docs.google.com"),
            new KeyValuePair<string, string>("google sheets", "sheets.google.com"),
            new KeyValuePair<string, string>("google drive", "drive.google.com"),
            new KeyValuePair<string, string>("google meet", "meet.google.com"),
            new KeyValuePair<string, string>("google calendar", "calendar.google.com"),
            new KeyValuePair<string, string>("figma", "figma.com"),
            new KeyValuePair<string, string>("notion", "notion.so"),
            new KeyValuePair<string, string>("linear", "linear.app"),
            new KeyValuePair<string, string>("slack", "slack.com"),
            new KeyValuePair<string, string>("discord", "discord.com"),
            new KeyValuePair<string, string>("whatsapp", "web.whatsapp.com"),
            new KeyValuePair<string, string>("telegram", "web.telegram.org"),
            new KeyValuePair<string, string>("spotify", "open.spotify.com"),
            new KeyValuePair<string, string>("vercel", "vercel.com"),
            new KeyValuePair<string, string>("cloudflare", "dash.cloudflare.com"),
            new KeyValuePair<string, string>("supabase", "supabase.com"),
            new KeyValuePair<string, string>("localhost", "localhost"),
            new KeyValuePair<string, string>("127.0.0.1", "localhost")
        };

        private static readonly Regex UrlLikeRegex = new Regex(
            @"^(?:https?://)?(?:localhost(?::\d+)?|(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?|[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+)(?:[/?#:].*)?$",
            RegexOptions.Compiled
        );

        [StructLayout(LayoutKind.Sequential)]
        private struct LASTINPUTINFO
        {
            public uint cbSize;
            public uint dwTime;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct RECT
        {
            public int Left;
            public int Top;
            public int Right;
            public int Bottom;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct MONITORINFO
        {
            public uint cbSize;
            public RECT rcMonitor;
            public RECT rcWork;
            public uint dwFlags;
        }

        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowTextLengthW(IntPtr hWnd);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowTextW(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetClassNameW(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll")]
        private static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);

        [DllImport("user32.dll")]
        private static extern bool IsIconic(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool IsZoomed(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool IsWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);

        [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")]
        private static extern IntPtr GetWindowLongPtr64(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")]
        private static extern IntPtr SetWindowLongPtr64(IntPtr hWnd, int nIndex, IntPtr dwNewLong);

        [DllImport("user32.dll")]
        private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

        [DllImport("user32.dll")]
        private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

        [DllImport("user32.dll")]
        private static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint dwFlags);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern bool GetMonitorInfoW(IntPtr hMonitor, ref MONITORINFO lpmi);

        [DllImport("kernel32.dll")]
        private static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, uint dwProcessId);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        private static extern bool QueryFullProcessImageNameW(IntPtr hProcess, uint dwFlags, StringBuilder lpExeName, ref uint lpdwSize);

        [DllImport("kernel32.dll")]
        private static extern bool CloseHandle(IntPtr hObject);

        [DllImport("kernel32.dll")]
        private static extern uint GetTickCount();

        [DllImport("kernel32.dll")]
        private static extern uint GetCurrentThreadId();

        private static long NowMs()
        {
            return (long)(DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
        }

        private static void Emit(Dictionary<string, object> payload)
        {
            string line = Json.Serialize(payload);
            lock (StdoutLock)
            {
                try
                {
                    Console.Out.WriteLine(line);
                    Console.Out.Flush();
                }
                catch
                {
                    Environment.Exit(0);
                }
            }
        }

        private static void EmitError(string message)
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["type"] = "error";
            d["ts"] = NowMs();
            d["message"] = message;
            Emit(d);
        }

        private static long GetIdleMs()
        {
            LASTINPUTINFO info = new LASTINPUTINFO();
            info.cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO));
            if (!GetLastInputInfo(ref info))
            {
                return 0;
            }
            uint tick = GetTickCount();
            uint elapsed = unchecked(tick - info.dwTime);
            return (long)elapsed;
        }

        private static bool IsFullscreenWindow(IntPtr hwnd, string appName)
        {
            if (hwnd == IntPtr.Zero || IsIconic(hwnd))
            {
                return false;
            }
            if (string.Equals(appName, "explorer.exe", StringComparison.OrdinalIgnoreCase))
            {
                return false;
            }
            StringBuilder clsBuf = new StringBuilder(128);
            GetClassNameW(hwnd, clsBuf, clsBuf.Capacity);
            string cls = clsBuf.ToString();
            if (cls == "Progman" || cls == "WorkerW" || cls == "Shell_TrayWnd" || cls == "Shell_SecondaryTrayWnd")
            {
                return false;
            }
            RECT rect;
            if (!GetWindowRect(hwnd, out rect))
            {
                return false;
            }
            IntPtr mon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
            if (mon == IntPtr.Zero)
            {
                return false;
            }
            MONITORINFO mi = new MONITORINFO();
            mi.cbSize = (uint)Marshal.SizeOf(typeof(MONITORINFO));
            if (!GetMonitorInfoW(mon, ref mi))
            {
                return false;
            }
            int winW = rect.Right - rect.Left;
            int winH = rect.Bottom - rect.Top;
            int monW = mi.rcMonitor.Right - mi.rcMonitor.Left;
            int monH = mi.rcMonitor.Bottom - mi.rcMonitor.Top;
            if (monW <= 0 || monH <= 0)
            {
                return false;
            }
            bool coversWidth = winW >= (int)(monW * 0.98);
            bool coversHeight = winH >= (int)(monH * 0.98);
            bool alignedOrigin = rect.Left <= mi.rcMonitor.Left + 4 && rect.Top <= mi.rcMonitor.Top + 4;
            if (!(coversWidth && coversHeight && alignedOrigin))
            {
                return false;
            }
            // Exclude normal maximized desktop windows that still carry a standard title bar (auto-hidden taskbar case)
            long style = GetWindowLongPtr64(hwnd, GWL_STYLE).ToInt64();
            if (IsZoomed(hwnd) && (style & WS_CAPTION) != 0)
            {
                return false;
            }
            return true;
        }

        private static void GetForegroundInfo(out long hwndVal, out uint pidVal, out string appName, out string exePath, out string title, out bool isFullscreen)
        {
            hwndVal = 0;
            pidVal = 0;
            appName = "";
            exePath = "";
            title = "";
            isFullscreen = false;

            IntPtr hwnd = GetForegroundWindow();
            if (hwnd == IntPtr.Zero)
            {
                return;
            }

            hwndVal = hwnd.ToInt64();
            int len = GetWindowTextLengthW(hwnd);
            if (len > 0)
            {
                StringBuilder titleBuf = new StringBuilder(len + 2);
                GetWindowTextW(hwnd, titleBuf, titleBuf.Capacity);
                title = titleBuf.ToString();
            }

            uint pid;
            GetWindowThreadProcessId(hwnd, out pid);
            pidVal = pid;
            if (pid != 0)
            {
                IntPtr handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
                if (handle != IntPtr.Zero)
                {
                    try
                    {
                        StringBuilder pathBuf = new StringBuilder(1024);
                        uint size = (uint)pathBuf.Capacity;
                        if (QueryFullProcessImageNameW(handle, 0, pathBuf, ref size))
                        {
                            exePath = pathBuf.ToString();
                        }
                    }
                    finally
                    {
                        CloseHandle(handle);
                    }
                }
            }

            if (!string.IsNullOrEmpty(exePath))
            {
                try
                {
                    appName = Path.GetFileName(exePath);
                }
                catch
                {
                    appName = "";
                }
            }
            isFullscreen = IsFullscreenWindow(hwnd, appName);
        }

        private static bool IsBrowser(string appName)
        {
            return ChromiumBrowsers.Contains(appName) || FirefoxBrowsers.Contains(appName);
        }

        private static bool IsIncognitoTitle(string title)
        {
            if (string.IsNullOrEmpty(title))
            {
                return false;
            }
            string low = title.ToLowerInvariant();
            for (int i = 0; i < IncognitoMarkers.Length; i++)
            {
                if (low.IndexOf(IncognitoMarkers[i], StringComparison.Ordinal) >= 0)
                {
                    return true;
                }
            }
            return false;
        }

        private static string DomainFromTitleFallback(string title)
        {
            if (string.IsNullOrEmpty(title))
            {
                return null;
            }
            string low = title.ToLowerInvariant();
            for (int i = 0; i < TitleDomainHints.Length; i++)
            {
                if (low.IndexOf(TitleDomainHints[i].Key, StringComparison.Ordinal) >= 0)
                {
                    return TitleDomainHints[i].Value;
                }
            }
            return null;
        }

        private static void NormalizeUrlAndDomain(string raw, out string url, out string domain)
        {
            url = null;
            domain = null;
            if (string.IsNullOrEmpty(raw))
            {
                return;
            }
            string s = raw.Trim();
            if (s.Length == 0 || s.IndexOf(' ') >= 0)
            {
                return;
            }
            string low = s.ToLowerInvariant();
            if (low.StartsWith("chrome://") || low.StartsWith("edge://") || low.StartsWith("brave://") ||
                low.StartsWith("about:") || low.StartsWith("chrome-extension://") || low.StartsWith("file://") ||
                low.StartsWith("view-source:"))
            {
                url = s;
                return;
            }
            if (!UrlLikeRegex.IsMatch(s))
            {
                return;
            }
            string fullUrl = (low.StartsWith("http://") || low.StartsWith("https://")) ? s : ("https://" + s);
            try
            {
                Uri parsed = new Uri(fullUrl);
                string host = (parsed.Host ?? "").ToLowerInvariant();
                if (host.StartsWith("www."))
                {
                    host = host.Substring(4);
                }
                if (host == "127.0.0.1")
                {
                    host = "localhost";
                }
                url = fullUrl;
                domain = host.Length > 0 ? host : null;
            }
            catch
            {
                url = null;
                domain = null;
            }
        }

        private static string FindOmniboxValue(AutomationElement root)
        {
            if (root == null)
            {
                return null;
            }
            Queue<KeyValuePair<AutomationElement, int>> queue = new Queue<KeyValuePair<AutomationElement, int>>();
            queue.Enqueue(new KeyValuePair<AutomationElement, int>(root, 0));
            AutomationElement fallbackEdit = null;
            int visited = 0;
            const int maxNodes = 220;
            const int maxDepth = 10;
            TreeWalker walker = TreeWalker.ControlViewWalker;

            while (queue.Count > 0 && visited < maxNodes)
            {
                KeyValuePair<AutomationElement, int> item = queue.Dequeue();
                AutomationElement ctrl = item.Key;
                int depth = item.Value;
                visited++;
                try
                {
                    string clsName = ctrl.Current.ClassName ?? "";
                    ControlType ctype = ctrl.Current.ControlType;
                    if (clsName == "OmniboxViewViews")
                    {
                        object vpObj;
                        if (ctrl.TryGetCurrentPattern(ValuePattern.Pattern, out vpObj))
                        {
                            ValuePattern vp = (ValuePattern)vpObj;
                            string val = vp.Current.Value;
                            if (!string.IsNullOrEmpty(val))
                            {
                                return val;
                            }
                        }
                    }
                    if (fallbackEdit == null && ctype == ControlType.Edit)
                    {
                        string nameLow = (ctrl.Current.Name ?? "").ToLowerInvariant();
                        if (nameLow.IndexOf("address", StringComparison.Ordinal) >= 0 ||
                            nameLow.IndexOf("search bar", StringComparison.Ordinal) >= 0 ||
                            nameLow.IndexOf("url", StringComparison.Ordinal) >= 0 ||
                            nameLow.IndexOf("omnibox", StringComparison.Ordinal) >= 0)
                        {
                            fallbackEdit = ctrl;
                        }
                    }
                    if (depth < maxDepth)
                    {
                        if (ctype == ControlType.Document || ctype == ControlType.Table ||
                            ctype == ControlType.List || ctype == ControlType.Tree)
                        {
                            continue;
                        }
                        AutomationElement child = walker.GetFirstChild(ctrl);
                        while (child != null && queue.Count < 400)
                        {
                            queue.Enqueue(new KeyValuePair<AutomationElement, int>(child, depth + 1));
                            child = walker.GetNextSibling(child);
                        }
                    }
                }
                catch
                {
                    continue;
                }
            }

            if (fallbackEdit != null)
            {
                try
                {
                    object vpObj;
                    if (fallbackEdit.TryGetCurrentPattern(ValuePattern.Pattern, out vpObj))
                    {
                        ValuePattern vp = (ValuePattern)vpObj;
                        string val = vp.Current.Value;
                        if (!string.IsNullOrEmpty(val))
                        {
                            return val;
                        }
                    }
                }
                catch
                {
                }
            }
            return null;
        }

        private sealed class BrowserUrlReader
        {
            private readonly Dictionary<string, string[]> _cache = new Dictionary<string, string[]>();
            private readonly object _reqLock = new object();
            private readonly AutoResetEvent _reqEvent = new AutoResetEvent(false);
            private readonly AutoResetEvent _doneEvent = new AutoResetEvent(false);
            private readonly Thread _worker;
            private volatile bool _busy;
            private long _reqHwnd;
            private string _resultRaw;
            private int _reqId;
            private int _doneId;

            public BrowserUrlReader()
            {
                _worker = new Thread(WorkerLoop);
                _worker.IsBackground = true;
                _worker.SetApartmentState(ApartmentState.STA);
                _worker.Start();
            }

            private void WorkerLoop()
            {
                while (true)
                {
                    _reqEvent.WaitOne();
                    int id;
                    long hwndVal;
                    lock (_reqLock)
                    {
                        id = _reqId;
                        hwndVal = _reqHwnd;
                    }
                    string raw = null;
                    try
                    {
                        AutomationElement root = AutomationElement.FromHandle(new IntPtr(hwndVal));
                        raw = FindOmniboxValue(root);
                    }
                    catch
                    {
                        raw = null;
                    }
                    lock (_reqLock)
                    {
                        _resultRaw = raw;
                        _doneId = id;
                        _busy = false;
                    }
                    _doneEvent.Set();
                }
            }

            private string QueryOmniboxWithTimeout(long hwndVal, int timeoutMs)
            {
                int myId;
                lock (_reqLock)
                {
                    if (_busy)
                    {
                        return null;
                    }
                    _busy = true;
                    _reqId++;
                    myId = _reqId;
                    _reqHwnd = hwndVal;
                    _resultRaw = null;
                    _doneEvent.Reset();
                }
                _reqEvent.Set();
                if (_doneEvent.WaitOne(timeoutMs))
                {
                    lock (_reqLock)
                    {
                        if (_doneId == myId)
                        {
                            return _resultRaw;
                        }
                    }
                }
                return null;
            }

            public void Read(long hwndVal, string appName, string title, out string url, out string domain)
            {
                url = null;
                domain = null;
                if (!IsBrowser(appName) || hwndVal == 0)
                {
                    return;
                }
                string cacheKey = hwndVal.ToString() + "|" + title;
                string[] cached;
                if (_cache.TryGetValue(cacheKey, out cached))
                {
                    url = cached[0];
                    domain = cached[1];
                    return;
                }

                bool uiaTimedOut = false;
                if (ChromiumBrowsers.Contains(appName))
                {
                    string raw = QueryOmniboxWithTimeout(hwndVal, 500);
                    if (raw != null)
                    {
                        NormalizeUrlAndDomain(raw, out url, out domain);
                    }
                    else if (_busy)
                    {
                        uiaTimedOut = true;
                    }
                }

                if (string.IsNullOrEmpty(domain))
                {
                    domain = DomainFromTitleFallback(title);
                }

                if (!uiaTimedOut)
                {
                    if (_cache.Count > 128)
                    {
                        _cache.Clear();
                    }
                    _cache[cacheKey] = new string[] { url, domain };
                }
            }
        }

        private static void MinimizeWindow(IntPtr hwnd)
        {
            if (hwnd != IntPtr.Zero && IsWindow(hwnd))
            {
                ShowWindow(hwnd, SW_MINIMIZE);
            }
        }

        private static void FocusWindow(IntPtr hwnd)
        {
            if (hwnd == IntPtr.Zero || !IsWindow(hwnd))
            {
                return;
            }
            try
            {
                if (IsIconic(hwnd))
                {
                    ShowWindow(hwnd, SW_RESTORE);
                }
                IntPtr fg = GetForegroundWindow();
                uint curTid = GetCurrentThreadId();
                uint dummy;
                uint fgTid = fg != IntPtr.Zero ? GetWindowThreadProcessId(fg, out dummy) : 0;
                uint targetTid = GetWindowThreadProcessId(hwnd, out dummy);
                if (fgTid != 0 && fgTid != curTid)
                {
                    AttachThreadInput(fgTid, curTid, true);
                }
                if (targetTid != 0 && targetTid != curTid)
                {
                    AttachThreadInput(targetTid, curTid, true);
                }
                SetForegroundWindow(hwnd);
                if (fgTid != 0 && fgTid != curTid)
                {
                    AttachThreadInput(fgTid, curTid, false);
                }
                if (targetTid != 0 && targetTid != curTid)
                {
                    AttachThreadInput(targetTid, curTid, false);
                }
            }
            catch
            {
                SetForegroundWindow(hwnd);
            }
        }

        private static void StripWindowFrame(IntPtr hwnd, bool keepResizable)
        {
            if (hwnd == IntPtr.Zero || !IsWindow(hwnd))
            {
                return;
            }
            try
            {
                long style = GetWindowLongPtr64(hwnd, GWL_STYLE).ToInt64();
                long mask = WS_CAPTION | WS_SYSMENU | (keepResizable ? 0L : WS_THICKFRAME);
                long nextStyle = style & ~mask;
                if (nextStyle != style)
                {
                    SetWindowLongPtr64(hwnd, GWL_STYLE, new IntPtr(nextStyle));
                    SetWindowPos(
                        hwnd,
                        IntPtr.Zero,
                        0,
                        0,
                        0,
                        0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED
                    );
                }
                int cornerNone = 1; // DWMWCP_DONOTROUND
                DwmSetWindowAttribute(hwnd, 33, ref cornerNone, 4);
                int borderNone = unchecked((int)0xFFFFFFFE); // DWMWA_COLOR_NONE
                DwmSetWindowAttribute(hwnd, 34, ref borderNone, 4);
            }
            catch (Exception ex)
            {
                EmitError("strip_frame error: " + ex.Message);
            }
        }

        private static void StyleGlassWindow(IntPtr hwnd, bool rounded, int backdrop, bool dark)
        {
            if (hwnd == IntPtr.Zero || !IsWindow(hwnd))
            {
                return;
            }
            try
            {
                int darkVal = dark ? 1 : 0;
                DwmSetWindowAttribute(hwnd, 20, ref darkVal, 4); // DWMWA_USE_IMMERSIVE_DARK_MODE
                int corner = rounded ? 2 : 1; // DWMWCP_ROUND / DWMWCP_DONOTROUND
                DwmSetWindowAttribute(hwnd, 33, ref corner, 4); // DWMWA_WINDOW_CORNER_PREFERENCE
                int borderNone = unchecked((int)0xFFFFFFFE); // DWMWA_COLOR_NONE
                DwmSetWindowAttribute(hwnd, 34, ref borderNone, 4); // DWMWA_BORDER_COLOR
                int backdropVal = backdrop; // 3 = Acrylic (DWMSBT_TRANSIENTWINDOW), 2 = Mica
                DwmSetWindowAttribute(hwnd, 38, ref backdropVal, 4); // DWMWA_SYSTEMBACKDROP_TYPE
            }
            catch (Exception ex)
            {
                EmitError("style_glass error: " + ex.Message);
            }
        }

        private static void StdinCommandLoop()
        {
            try
            {
                string line;
                while ((line = Console.In.ReadLine()) != null)
                {
                    string text = line.Trim();
                    if (text.Length == 0)
                    {
                        continue;
                    }
                    try
                    {
                        Dictionary<string, object> msg = Json.Deserialize<Dictionary<string, object>>(text);
                        if (msg == null)
                        {
                            continue;
                        }
                        object cmdObj;
                        string cmd = msg.TryGetValue("cmd", out cmdObj) && cmdObj != null ? cmdObj.ToString() : "";
                        long hwndVal = 0;
                        object hwndObj;
                        if (msg.TryGetValue("hwnd", out hwndObj) && hwndObj != null)
                        {
                            long.TryParse(hwndObj.ToString(), out hwndVal);
                        }
                        if (cmd == "minimize" && hwndVal != 0)
                        {
                            MinimizeWindow(new IntPtr(hwndVal));
                        }
                        else if (cmd == "focus" && hwndVal != 0)
                        {
                            FocusWindow(new IntPtr(hwndVal));
                        }
                        else if (cmd == "strip_frame" && hwndVal != 0)
                        {
                            bool keepResizable = false;
                            object krObj;
                            if (msg.TryGetValue("keep_resizable", out krObj) && krObj != null)
                            {
                                bool parsedKr;
                                if (bool.TryParse(krObj.ToString(), out parsedKr))
                                {
                                    keepResizable = parsedKr;
                                }
                            }
                            StripWindowFrame(new IntPtr(hwndVal), keepResizable);
                        }
                        else if (cmd == "style_glass" && hwndVal != 0)
                        {
                            bool rounded = true;
                            object roundedObj;
                            if (msg.TryGetValue("rounded", out roundedObj) && roundedObj != null)
                            {
                                bool parsedBool;
                                if (bool.TryParse(roundedObj.ToString(), out parsedBool))
                                {
                                    rounded = parsedBool;
                                }
                            }
                            int backdrop = 3;
                            object backdropObj;
                            if (msg.TryGetValue("backdrop", out backdropObj) && backdropObj != null)
                            {
                                int parsedBackdrop;
                                if (int.TryParse(backdropObj.ToString(), out parsedBackdrop))
                                {
                                    backdrop = parsedBackdrop;
                                }
                            }
                            bool dark = true;
                            object darkObj;
                            if (msg.TryGetValue("dark", out darkObj) && darkObj != null)
                            {
                                bool parsedDark;
                                if (bool.TryParse(darkObj.ToString(), out parsedDark))
                                {
                                    dark = parsedDark;
                                }
                            }
                            StyleGlassWindow(new IntPtr(hwndVal), rounded, backdrop, dark);
                        }
                        else if (cmd == "ping")
                        {
                            Dictionary<string, object> pong = new Dictionary<string, object>();
                            pong["type"] = "pong";
                            pong["ts"] = NowMs();
                            Emit(pong);
                        }
                    }
                    catch (Exception ex)
                    {
                        EmitError("cmd error: " + ex.Message);
                    }
                }
            }
            catch
            {
            }
        }

        private static Dictionary<string, object> TakeSnapshot(BrowserUrlReader reader, long idleThresholdMs)
        {
            long ts = NowMs();
            long idleMs = GetIdleMs();
            long hwndVal;
            uint pidVal;
            string appName;
            string exePath;
            string title;
            bool isFullscreen;
            GetForegroundInfo(out hwndVal, out pidVal, out appName, out exePath, out title, out isFullscreen);

            bool isIdle = idleMs >= idleThresholdMs;
            bool incognito = false;
            string url = null;
            string domain = null;

            if (IsBrowser(appName) && IsIncognitoTitle(title))
            {
                incognito = true;
                title = "[Private Window]";
            }
            else if (!isIdle && IsBrowser(appName))
            {
                reader.Read(hwndVal, appName, title, out url, out domain);
            }

            Dictionary<string, object> payload = new Dictionary<string, object>();
            payload["type"] = isIdle ? "idle" : "activity";
            payload["ts"] = ts;
            payload["hwnd"] = hwndVal;
            payload["pid"] = pidVal;
            payload["app_name"] = string.IsNullOrEmpty(appName) ? "Unknown" : appName;
            payload["exe_path"] = exePath ?? "";
            payload["window_title"] = title ?? "";
            payload["url"] = url;
            payload["domain"] = domain;
            payload["is_incognito"] = incognito;
            payload["is_fullscreen"] = isFullscreen;
            payload["idle_ms"] = idleMs;
            return payload;
        }

        private static int Main(string[] args)
        {
            try
            {
                Console.OutputEncoding = new UTF8Encoding(false);
                Console.InputEncoding = new UTF8Encoding(false);
            }
            catch
            {
            }
            try
            {
                SetProcessDPIAware();
            }
            catch
            {
            }

            bool once = false;
            int idleSec = 180;
            int pollMs = 1000;

            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--once")
                {
                    once = true;
                }
                else if (args[i] == "--idle-sec" && i + 1 < args.Length)
                {
                    int parsed;
                    if (int.TryParse(args[i + 1], out parsed))
                    {
                        idleSec = parsed;
                    }
                    i++;
                }
                else if (args[i] == "--poll-ms" && i + 1 < args.Length)
                {
                    int parsed;
                    if (int.TryParse(args[i + 1], out parsed))
                    {
                        pollMs = parsed;
                    }
                    i++;
                }
            }

            BrowserUrlReader reader = new BrowserUrlReader();
            long idleThresholdMs = (long)Math.Max(10, idleSec) * 1000L;
            int sleepMs = Math.Max(250, pollMs);

            if (once)
            {
                Emit(TakeSnapshot(reader, idleThresholdMs));
                return 0;
            }

            Thread cmdThread = new Thread(StdinCommandLoop);
            cmdThread.IsBackground = true;
            cmdThread.Start();

            string lastKey = null;
            long lastEmitTs = 0;

            while (true)
            {
                try
                {
                    Dictionary<string, object> ev = TakeSnapshot(reader, idleThresholdMs);
                    string key = string.Format("{0}|{1}|{2}|{3}|{4}|{5}",
                        ev["type"], ev["app_name"], ev["domain"] ?? "", ev["window_title"], ev["is_incognito"], ev["is_fullscreen"]);
                    long now = (long)ev["ts"];
                    if (key != lastKey)
                    {
                        Emit(ev);
                        lastKey = key;
                        lastEmitTs = now;
                    }
                    else if (now - lastEmitTs >= 15000)
                    {
                        Dictionary<string, object> hb = new Dictionary<string, object>(ev);
                        hb["type"] = "heartbeat";
                        Emit(hb);
                        lastEmitTs = now;
                    }
                }
                catch (Exception ex)
                {
                    EmitError(ex.Message);
                }
                Thread.Sleep(sleepMs);
            }
        }
    }
}
