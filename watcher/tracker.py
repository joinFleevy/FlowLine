#!/usr/bin/env python3
"""Flowline native Windows activity watcher (Win32 + UI Automation).

Streams NDJSON events to stdout every second on change or every 15s heartbeat.
Accepts NDJSON commands on stdin:
  {"cmd": "minimize", "hwnd": 12345}
  {"cmd": "focus", "hwnd": 12345}
"""

from __future__ import annotations

import argparse
import ctypes
from ctypes import wintypes
import json
import os
import re
import sys
import threading
import time
from urllib.parse import urlparse

# Ensure UTF-8 stdout/stdin regardless of Windows codepage
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stdin, "reconfigure"):
    sys.stdin.reconfigure(encoding="utf-8", errors="replace")

user32 = ctypes.windll.user32
kernel32 = ctypes.windll.kernel32

PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
SW_MINIMIZE = 6
SW_RESTORE = 9

GWL_STYLE = -16
WS_CAPTION = 0x00C00000
WS_THICKFRAME = 0x00040000
WS_BORDER = 0x00800000
WS_SYSMENU = 0x00080000
WS_DLGFRAME = 0x00400000
WS_POPUP = 0x80000000
SWP_NOMOVE = 0x0002
SWP_NOSIZE = 0x0001
SWP_NOZORDER = 0x0004
SWP_NOACTIVATE = 0x0010
SWP_FRAMECHANGED = 0x0020

CHROMIUM_BROWSERS = {
    "chrome.exe",
    "msedge.exe",
    "brave.exe",
    "opera.exe",
    "vivaldi.exe",
    "arc.exe",
}
FIREFOX_BROWSERS = {"firefox.exe", "zen.exe", "waterfox.exe", "librewolf.exe"}
ALL_BROWSERS = CHROMIUM_BROWSERS | FIREFOX_BROWSERS

INCOGNITO_MARKERS = (
    "inprivate",
    "incognito",
    "private browsing",
    "navigation privée",
    "private window",
)

# Window-title heuristics when UI Automation cannot expose URL (e.g. Firefox or fallback)
TITLE_DOMAIN_HINTS: list[tuple[str, str]] = [
    ("youtube", "youtube.com"),
    ("github", "github.com"),
    ("gitlab", "gitlab.com"),
    ("stack overflow", "stackoverflow.com"),
    ("reddit", "reddit.com"),
    ("twitter", "x.com"),
    (" / x", "x.com"),
    ("instagram", "instagram.com"),
    ("tiktok", "tiktok.com"),
    ("facebook", "facebook.com"),
    ("linkedin", "linkedin.com"),
    ("netflix", "netflix.com"),
    ("twitch", "twitch.tv"),
    ("chatgpt", "chatgpt.com"),
    ("claude", "claude.ai"),
    ("gemini", "gemini.google.com"),
    ("gmail", "mail.google.com"),
    ("google docs", "docs.google.com"),
    ("google sheets", "sheets.google.com"),
    ("google drive", "drive.google.com"),
    ("google meet", "meet.google.com"),
    ("google calendar", "calendar.google.com"),
    ("figma", "figma.com"),
    ("notion", "notion.so"),
    ("linear", "linear.app"),
    ("slack", "slack.com"),
    ("discord", "discord.com"),
    ("whatsapp", "web.whatsapp.com"),
    ("telegram", "web.telegram.org"),
    ("spotify", "open.spotify.com"),
    ("vercel", "vercel.com"),
    ("cloudflare", "dash.cloudflare.com"),
    ("supabase", "supabase.com"),
    ("localhost", "localhost"),
    ("127.0.0.1", "localhost"),
]

URL_LIKE_RE = re.compile(
    r"^(?:https?://)?(?:localhost(?::\d+)?|(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?|[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+)(?:[/?#:].*)?$"
)


class LASTINPUTINFO(ctypes.Structure):
    _fields_ = [
        ("cbSize", wintypes.UINT),
        ("dwTime", wintypes.DWORD),
    ]


class RECT(ctypes.Structure):
    _fields_ = [
        ("left", ctypes.c_long),
        ("top", ctypes.c_long),
        ("right", ctypes.c_long),
        ("bottom", ctypes.c_long),
    ]


class MONITORINFO(ctypes.Structure):
    _fields_ = [
        ("cbSize", wintypes.DWORD),
        ("rcMonitor", RECT),
        ("rcWork", RECT),
        ("dwFlags", wintypes.DWORD),
    ]


MONITOR_DEFAULTTONEAREST = 2


# Configure signatures properly for 64-bit Windows handles
user32.GetForegroundWindow.restype = wintypes.HWND
user32.GetWindowTextLengthW.argtypes = [wintypes.HWND]
user32.GetWindowTextLengthW.restype = ctypes.c_int
user32.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
user32.GetWindowTextW.restype = ctypes.c_int
user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
user32.GetWindowThreadProcessId.restype = wintypes.DWORD
user32.GetLastInputInfo.argtypes = [ctypes.POINTER(LASTINPUTINFO)]
user32.GetLastInputInfo.restype = wintypes.BOOL
user32.IsIconic.argtypes = [wintypes.HWND]
user32.IsIconic.restype = wintypes.BOOL
user32.IsWindow.argtypes = [wintypes.HWND]
user32.IsWindow.restype = wintypes.BOOL
user32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
user32.ShowWindow.restype = wintypes.BOOL
user32.SetForegroundWindow.argtypes = [wintypes.HWND]
user32.SetForegroundWindow.restype = wintypes.BOOL
user32.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(RECT)]
user32.GetWindowRect.restype = wintypes.BOOL
user32.GetClassNameW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
user32.GetClassNameW.restype = ctypes.c_int
user32.MonitorFromWindow.argtypes = [wintypes.HWND, wintypes.DWORD]
user32.MonitorFromWindow.restype = wintypes.HMONITOR
user32.GetMonitorInfoW.argtypes = [wintypes.HMONITOR, ctypes.POINTER(MONITORINFO)]
user32.GetMonitorInfoW.restype = wintypes.BOOL
user32.SetWindowPos.argtypes = [
    wintypes.HWND,
    wintypes.HWND,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_int,
    wintypes.UINT,
]
user32.SetWindowPos.restype = wintypes.BOOL

_LONG_PTR = ctypes.c_ssize_t
if hasattr(user32, "GetWindowLongPtrW"):
    _get_window_long = user32.GetWindowLongPtrW
    _set_window_long = user32.SetWindowLongPtrW
else:
    _get_window_long = user32.GetWindowLongW
    _set_window_long = user32.SetWindowLongW
_get_window_long.argtypes = [wintypes.HWND, ctypes.c_int]
_get_window_long.restype = _LONG_PTR
_set_window_long.argtypes = [wintypes.HWND, ctypes.c_int, _LONG_PTR]
_set_window_long.restype = _LONG_PTR

kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
kernel32.OpenProcess.restype = wintypes.HANDLE
kernel32.QueryFullProcessImageNameW.argtypes = [
    wintypes.HANDLE,
    wintypes.DWORD,
    wintypes.LPWSTR,
    ctypes.POINTER(wintypes.DWORD),
]
kernel32.QueryFullProcessImageNameW.restype = wintypes.BOOL
kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
kernel32.CloseHandle.restype = wintypes.BOOL
kernel32.GetTickCount.restype = wintypes.DWORD
kernel32.GetTickCount64.restype = ctypes.c_uint64


def emit(payload: dict) -> None:
    try:
        sys.stdout.write(json.dumps(payload, ensure_ascii=False) + "\n")
        sys.stdout.flush()
    except BrokenPipeError:
        os._exit(0)


def get_idle_ms() -> int:
    info = LASTINPUTINFO()
    info.cbSize = ctypes.sizeof(LASTINPUTINFO)
    if not user32.GetLastInputInfo(ctypes.byref(info)):
        return 0
    tick = kernel32.GetTickCount() & 0xFFFFFFFF
    elapsed = (tick - (info.dwTime & 0xFFFFFFFF)) & 0xFFFFFFFF
    return int(elapsed)


def is_fullscreen_window(hwnd: int, app_name: str) -> bool:
    if not hwnd or user32.IsIconic(hwnd):
        return False
    if app_name.lower() == "explorer.exe":
        return False
    cls_buf = ctypes.create_unicode_buffer(128)
    user32.GetClassNameW(hwnd, cls_buf, 128)
    if cls_buf.value in ("Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd"):
        return False
    rect = RECT()
    if not user32.GetWindowRect(hwnd, ctypes.byref(rect)):
        return False
    mon = user32.MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST)
    if not mon:
        return False
    mi = MONITORINFO()
    mi.cbSize = ctypes.sizeof(MONITORINFO)
    if not user32.GetMonitorInfoW(mon, ctypes.byref(mi)):
        return False
    win_w = rect.right - rect.left
    win_h = rect.bottom - rect.top
    mon_w = mi.rcMonitor.right - mi.rcMonitor.left
    mon_h = mi.rcMonitor.bottom - mi.rcMonitor.top
    if mon_w <= 0 or mon_h <= 0:
        return False
    return (
        win_w >= int(mon_w * 0.98)
        and win_h >= int(mon_h * 0.98)
        and rect.left <= mi.rcMonitor.left + 4
        and rect.top <= mi.rcMonitor.top + 4
    )


def get_foreground_info() -> tuple[int, int, str, str, str, bool]:
    hwnd = user32.GetForegroundWindow()
    if not hwnd:
        return 0, 0, "", "", "", False

    length = user32.GetWindowTextLengthW(hwnd)
    title_buf = ctypes.create_unicode_buffer(max(length + 1, 1))
    if length > 0:
        user32.GetWindowTextW(hwnd, title_buf, length + 1)
    title = title_buf.value or ""

    pid = wintypes.DWORD(0)
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    exe_path = ""
    if pid.value:
        handle = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid.value)
        if handle:
            try:
                size = wintypes.DWORD(1024)
                buf = ctypes.create_unicode_buffer(size.value)
                if kernel32.QueryFullProcessImageNameW(handle, 0, buf, ctypes.byref(size)):
                    exe_path = buf.value
            finally:
                kernel32.CloseHandle(handle)

    app_name = os.path.basename(exe_path) if exe_path else ""
    return int(hwnd), int(pid.value), app_name, exe_path, title, is_fullscreen_window(hwnd, app_name)


def is_incognito_title(title: str) -> bool:
    low = title.lower()
    return any(marker in low for marker in INCOGNITO_MARKERS)


def normalize_url_and_domain(raw: str | None) -> tuple[str | None, str | None]:
    if not raw:
        return None, None
    s = raw.strip()
    if not s or " " in s:
        return None, None
    if s.startswith(("chrome://", "edge://", "brave://", "about:", "chrome-extension://", "file://", "view-source:")):
        return s, None
    if not URL_LIKE_RE.match(s):
        return None, None
    url = s if s.startswith(("http://", "https://")) else f"https://{s}"
    try:
        parsed = urlparse(url)
        host = (parsed.hostname or "").lower()
        if host.startswith("www."):
            host = host[4:]
        if host == "127.0.0.1":
            host = "localhost"
        return url, host or None
    except Exception:
        return None, None


def domain_from_title_fallback(title: str) -> str | None:
    low = title.lower()
    for needle, domain in TITLE_DOMAIN_HINTS:
        if needle in low:
            return domain
    return None


def find_omnibox_value(root_ctrl, uia_mod, max_depth: int = 10) -> str | None:
    """Bounded BFS for Chromium OmniboxViewViews / EditControl address bar."""
    queue: list[tuple[object, int]] = [(root_ctrl, 0)]
    fallback_edit = None
    visited = 0
    max_nodes = 220

    while queue and visited < max_nodes:
        ctrl, depth = queue.pop(0)
        visited += 1
        try:
            cls_name = getattr(ctrl, "ClassName", "") or ""
            ctrl_type = getattr(ctrl, "ControlTypeName", "") or ""
            if cls_name == "OmniboxViewViews":
                vp = ctrl.GetValuePattern()
                if vp and vp.Value:
                    return str(vp.Value)
            if (
                fallback_edit is None
                and ctrl_type == "EditControl"
                and any(k in (getattr(ctrl, "Name", "") or "").lower() for k in ("address", "search bar", "url", "omnibox"))
            ):
                fallback_edit = ctrl
            if depth < max_depth:
                # Skip huge document/web content trees
                if ctrl_type in ("DocumentControl", "TableControl", "ListControl", "TreeControl"):
                    continue
                child = ctrl.GetFirstChildControl()
                while child is not None and len(queue) < 400:
                    queue.append((child, depth + 1))
                    child = child.GetNextSiblingControl()
        except Exception:
            continue

    if fallback_edit is not None:
        try:
            vp = fallback_edit.GetValuePattern()
            if vp and vp.Value:
                return str(vp.Value)
        except Exception:
            pass
    return None


class BrowserUrlReader:
    def __init__(self) -> None:
        self._uia = None
        self._init_done = False
        self._cache: dict[tuple[int, str], tuple[str | None, str | None]] = {}

    def _ensure_uia(self) -> None:
        if self._init_done:
            return
        self._init_done = True
        try:
            import uiautomation as auto  # type: ignore

            auto.SetGlobalSearchTimeout(0.4)
            self._uia = auto
        except Exception as exc:
            emit({"type": "error", "ts": int(time.time() * 1000), "message": f"UIA init skipped: {exc}"})
            self._uia = None

    def read(self, hwnd: int, app_name: str, title: str) -> tuple[str | None, str | None]:
        low_app = app_name.lower()
        if low_app not in ALL_BROWSERS or not hwnd:
            return None, None

        cache_key = (hwnd, title)
        if cache_key in self._cache:
            return self._cache[cache_key]

        url: str | None = None
        domain: str | None = None

        if low_app in CHROMIUM_BROWSERS:
            self._ensure_uia()
            if self._uia is not None:
                try:
                    root = self._uia.ControlFromHandle(hwnd)
                    if root is not None:
                        raw = find_omnibox_value(root, self._uia)
                        url, domain = normalize_url_and_domain(raw)
                except Exception:
                    url, domain = None, None

        if not domain:
            domain = domain_from_title_fallback(title)

        # Bound cache size
        if len(self._cache) > 128:
            self._cache.clear()
        self._cache[cache_key] = (url, domain)
        return url, domain


def minimize_window(hwnd: int) -> None:
    if hwnd and user32.IsWindow(hwnd):
        user32.ShowWindow(hwnd, SW_MINIMIZE)


def focus_window(hwnd: int) -> None:
    if not hwnd or not user32.IsWindow(hwnd):
        return
    try:
        if user32.IsIconic(hwnd):
            user32.ShowWindow(hwnd, SW_RESTORE)
        fg = user32.GetForegroundWindow()
        cur_tid = kernel32.GetCurrentThreadId()
        fg_tid = user32.GetWindowThreadProcessId(fg, None) if fg else 0
        target_tid = user32.GetWindowThreadProcessId(hwnd, None)
        if fg_tid and fg_tid != cur_tid:
            user32.AttachThreadInput(fg_tid, cur_tid, True)
        if target_tid and target_tid != cur_tid:
            user32.AttachThreadInput(target_tid, cur_tid, True)
        user32.SetForegroundWindow(hwnd)
        if fg_tid and fg_tid != cur_tid:
            user32.AttachThreadInput(fg_tid, cur_tid, False)
        if target_tid and target_tid != cur_tid:
            user32.AttachThreadInput(target_tid, cur_tid, False)
    except Exception:
        user32.SetForegroundWindow(hwnd)


def strip_window_frame(hwnd: int) -> None:
    if not hwnd or not user32.IsWindow(hwnd):
        return
    try:
        style = _get_window_long(hwnd, GWL_STYLE)
        strip_mask = WS_CAPTION | WS_THICKFRAME | WS_BORDER | WS_SYSMENU | WS_DLGFRAME
        new_style = (style & ~strip_mask) | WS_POPUP
        _set_window_long(hwnd, GWL_STYLE, new_style)
        user32.SetWindowPos(
            hwnd,
            0,
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
        )
    except Exception as exc:
        emit({"type": "error", "ts": int(time.time() * 1000), "message": f"strip_frame error: {exc}"})


def stdin_command_loop() -> None:
    for line in sys.stdin:
        text = line.strip()
        if not text:
            continue
        try:
            msg = json.loads(text)
            cmd = msg.get("cmd")
            hwnd = int(msg.get("hwnd") or 0)
            if cmd == "minimize" and hwnd:
                minimize_window(hwnd)
            elif cmd == "focus" and hwnd:
                focus_window(hwnd)
            elif cmd == "strip_frame" and hwnd:
                strip_window_frame(hwnd)
            elif cmd == "ping":
                emit({"type": "pong", "ts": int(time.time() * 1000)})
        except Exception as exc:
            emit({"type": "error", "ts": int(time.time() * 1000), "message": f"cmd error: {exc}"})


def snapshot(reader: BrowserUrlReader, idle_threshold_ms: int) -> dict:
    ts = int(time.time() * 1000)
    idle_ms = get_idle_ms()
    hwnd, pid, app_name, exe_path, title, is_fullscreen = get_foreground_info()
    is_idle = idle_ms >= idle_threshold_ms

    incognito = False
    url: str | None = None
    domain: str | None = None

    if app_name.lower() in ALL_BROWSERS and is_incognito_title(title):
        incognito = True
        title = "[Private Window]"
    elif not is_idle and app_name.lower() in ALL_BROWSERS:
        url, domain = reader.read(hwnd, app_name, title)

    return {
        "type": "idle" if is_idle else "activity",
        "ts": ts,
        "hwnd": hwnd,
        "pid": pid,
        "app_name": app_name or "Unknown",
        "exe_path": exe_path,
        "window_title": title,
        "url": url,
        "domain": domain,
        "is_incognito": incognito,
        "is_fullscreen": is_fullscreen,
        "idle_ms": idle_ms,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--once", action="store_true", help="Emit one snapshot and exit")
    parser.add_argument("--idle-sec", type=int, default=180, help="Idle threshold seconds")
    parser.add_argument("--poll-ms", type=int, default=1000, help="Poll interval ms")
    args = parser.parse_args()

    # Keep UIA COM apartment cleanly initialized on this thread when available
    com_ctx = None
    try:
        import uiautomation as auto  # type: ignore

        com_ctx = auto.UIAutomationInitializerInThread()
        com_ctx.__enter__()
    except Exception:
        com_ctx = None

    reader = BrowserUrlReader()
    idle_threshold_ms = max(10, args.idle_sec) * 1000
    poll_sec = max(0.25, args.poll_ms / 1000.0)

    try:
        if args.once:
            emit(snapshot(reader, idle_threshold_ms))
            return

        cmd_thread = threading.Thread(target=stdin_command_loop, daemon=True)
        cmd_thread.start()

        last_key = None
        last_emit_ts = 0

        while True:
            try:
                ev = snapshot(reader, idle_threshold_ms)
                key = (ev["type"], ev["app_name"], ev["domain"], ev["window_title"], ev["is_incognito"], ev["is_fullscreen"])
                now = ev["ts"]
                if key != last_key:
                    emit(ev)
                    last_key = key
                    last_emit_ts = now
                elif now - last_emit_ts >= 15000:
                    hb = dict(ev)
                    hb["type"] = "heartbeat"
                    emit(hb)
                    last_emit_ts = now
            except Exception as exc:
                emit({"type": "error", "ts": int(time.time() * 1000), "message": str(exc)})
            time.sleep(poll_sec)
    finally:
        if com_ctx is not None:
            try:
                com_ctx.__exit__(None, None, None)
            except Exception:
                pass


if __name__ == "__main__":
    main()
