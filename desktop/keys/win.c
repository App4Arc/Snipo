// Windows: low-level hooks to see keys, SendInput to press them.
#define COBJMACROS
#include "keys.h"
#include <windows.h>
#include <ole2.h>
#include <oleacc.h>
#include <uiautomation.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>

#define MINE 0x534E4950 // marks the keys we press ourselves

static HWND front, focus;
static HHOOK keys_hook, mouse_hook; static DWORD seen; // when the hooks last saw anything
static int shift_l, shift_r, ctrl_l, ctrl_r; // held by hand, not by us

static int down(int vk) { return GetAsyncKeyState(vk) < 0; }

/* ---------- Which app ---------- */

static void name_of(HWND w, char *out, int size) {
  DWORD pid = 0; WCHAR path[1024]; DWORD n = 1024;
  out[0] = 0;
  GetWindowThreadProcessId(w, &pid);
  HANDLE p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
  if (!p) return;
  if (QueryFullProcessImageNameW(p, 0, path, &n)) {
    WCHAR *base = wcsrchr(path, L'\\'); base = base ? base + 1 : path;
    size_t len = wcslen(base);
    if (len > 4 && !_wcsicmp(base + len - 4, L".exe")) base[len - 4] = 0;
    WideCharToMultiByte(CP_UTF8, 0, base, -1, out, size, NULL, NULL);
  }
  CloseHandle(p);
}
static DWORD follow(void) { // tells the engine about a new app or field; returns the thread typed in
  HWND w = GetForegroundWindow();
  DWORD t = w ? GetWindowThreadProcessId(w, NULL) : 0;
  GUITHREADINFO g = { .cbSize = sizeof g };
  HWND f = t && GetGUIThreadInfo(t, &g) ? g.hwndFocus : NULL;
  if (w != front) { char name[512]; front = w; focus = f; name_of(w, name, sizeof name); eng_app(name); }
  else if (f != focus) { focus = f; eng_moved(); }
  return f ? GetWindowThreadProcessId(f, NULL) : t;
}

/* ---------- Keys coming in ---------- */

static LRESULT CALLBACK on_key(int code, WPARAM wp, LPARAM lp) {
  const KBDLLHOOKSTRUCT *k = (const KBDLLHOOKSTRUCT *)lp;
  seen = GetTickCount();
  if (code != HC_ACTION || k->dwExtraInfo == MINE) return CallNextHookEx(NULL, code, wp, lp);
  int press = wp == WM_KEYDOWN || wp == WM_SYSKEYDOWN, vk = (int)k->vkCode;
  switch (vk) {
    case VK_LSHIFT: shift_l = press; break;
    case VK_RSHIFT: shift_r = press; break;
    case VK_LCONTROL: ctrl_l = press; break;
    case VK_RCONTROL: ctrl_r = press; break;
  }
  if (!press) return CallNextHookEx(NULL, code, wp, lp);
  switch (vk) {
    case VK_LSHIFT: case VK_RSHIFT: case VK_SHIFT: case VK_LCONTROL: case VK_RCONTROL: case VK_CONTROL:
    case VK_LMENU: case VK_RMENU: case VK_MENU: case VK_CAPITAL: case VK_NUMLOCK: case VK_SCROLL:
      return CallNextHookEx(NULL, code, wp, lp);
  }
  DWORD thread = follow();
  int shift = down(VK_SHIFT), ctrl = down(VK_CONTROL), alt = down(VK_MENU), win = down(VK_LWIN) || down(VK_RWIN);
  Key key = { K_OTHER, 0, !shift && !ctrl && !alt && !win };
  int altgr = ctrl && alt && !win;
  cp_t second = 0;
  if (vk == VK_PACKET) { key.kind = K_CHAR; key.cp = k->scanCode; }
  else if (vk == VK_BACK) key.kind = K_BACK;
  else if (vk == VK_RETURN) key.kind = K_ENTER;
  else if (vk == VK_TAB) key.kind = K_TAB;
  else if (vk == VK_ESCAPE) key.kind = K_ESC;
  else if (vk == VK_UP) key.kind = K_UP;
  else if (vk == VK_DOWN) key.kind = K_DOWN;
  else if (altgr || !(ctrl || alt || win)) {
    BYTE state[256] = { 0 }; WCHAR text[8];
    if (shift) state[VK_SHIFT] = 0x80;
    if (altgr) state[VK_CONTROL] = state[VK_MENU] = 0x80;
    if (GetKeyState(VK_CAPITAL) & 1) state[VK_CAPITAL] = 1;
    if (GetKeyState(VK_NUMLOCK) & 1) state[VK_NUMLOCK] = 1;
    // 4: leaves half-typed accents alone
    int n = ToUnicodeEx(k->vkCode, k->scanCode, state, text, 8, 4, GetKeyboardLayout(thread));
    if (n < 0) return CallNextHookEx(NULL, code, wp, lp); // an accent waiting for its letter
    if (n > 0 && text[0] >= 32) {
      key.kind = K_CHAR; key.cp = text[0];
      if (n > 1 && IS_SURROGATE_PAIR(text[0], text[1])) key.cp = 0x10000 + ((text[0] - 0xD800u) << 10) + (text[1] - 0xDC00u);
      else if (n > 1) second = text[1];
    }
  }
  int keep = eng_key(key);
  if (second && !keep) { Key more = { K_CHAR, second, 1 }; eng_key(more); }
  return keep ? 1 : CallNextHookEx(NULL, code, wp, lp);
}
static LRESULT CALLBACK on_mouse(int code, WPARAM wp, LPARAM lp) {
  seen = GetTickCount();
  if (code == HC_ACTION && (wp == WM_LBUTTONDOWN || wp == WM_RBUTTONDOWN || wp == WM_MBUTTONDOWN)) eng_click();
  return CallNextHookEx(NULL, code, wp, lp);
}

static int hook(void) {
  HHOOK k = SetWindowsHookExW(WH_KEYBOARD_LL, on_key, GetModuleHandleW(NULL), 0), m = SetWindowsHookExW(WH_MOUSE_LL, on_mouse, GetModuleHandleW(NULL), 0);
  if (k) { if (keys_hook) UnhookWindowsHookEx(keys_hook); keys_hook = k; }
  if (m) { if (mouse_hook) UnhookWindowsHookEx(mouse_hook); mouse_hook = m; }
  seen = GetTickCount();
  return k != NULL;
}
// Windows drops a hook without a word when the computer was too busy to answer in time.
// The person did something the hooks didn't see: put them back.
static void CALLBACK check(HWND w, UINT m, UINT_PTR id, DWORD now) {
  (void)w; (void)m; (void)id; (void)now;
  LASTINPUTINFO i = { .cbSize = sizeof i };
  if (GetLastInputInfo(&i) && (LONG)(i.dwTime - seen) > 1000) hook();
}

/* ---------- Pressing keys ---------- */

static void press(WORD vk, WCHAR c, DWORD flags) {
  INPUT i = { .type = INPUT_KEYBOARD };
  i.ki.wVk = vk; i.ki.dwFlags = flags; i.ki.dwExtraInfo = MINE;
  i.ki.wScan = c ? c : (WORD)MapVirtualKeyW(vk, MAPVK_VK_TO_VSC);
  SendInput(1, &i, sizeof i);
}
static void tap(WORD vk, DWORD flags) { press(vk, 0, flags); press(vk, 0, flags | KEYEVENTF_KEYUP); }
static void unit(WCHAR c) { press(0, c, KEYEVENTF_UNICODE); press(0, c, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP); }

// Shift may still be down from the shortcut's last character
void sys_begin(void) {
  // Let go while the screen was locked, say: then it must not be pressed again at the end
  if (!down(VK_LSHIFT)) shift_l = 0;
  if (!down(VK_RSHIFT)) shift_r = 0;
  if (!down(VK_LCONTROL)) ctrl_l = 0;
  if (!down(VK_RCONTROL)) ctrl_r = 0;
  if (shift_l) press(VK_LSHIFT, 0, KEYEVENTF_KEYUP);
  if (shift_r) press(VK_RSHIFT, 0, KEYEVENTF_KEYUP);
  if (ctrl_l) press(VK_LCONTROL, 0, KEYEVENTF_KEYUP);
  if (ctrl_r) press(VK_RCONTROL, 0, KEYEVENTF_KEYUP | KEYEVENTF_EXTENDEDKEY);
}
void sys_end(void) {
  if (shift_l) press(VK_LSHIFT, 0, 0);
  if (shift_r) press(VK_RSHIFT, 0, 0);
  if (ctrl_l) press(VK_LCONTROL, 0, 0);
  if (ctrl_r) press(VK_RCONTROL, 0, KEYEVENTF_EXTENDEDKEY);
}
void sys_send(Kind kind, cp_t c) {
  switch (kind) {
    case K_CHAR:
      if (c >= 0x10000) { c -= 0x10000; unit((WCHAR)(0xD800 + (c >> 10))); unit((WCHAR)(0xDC00 + (c & 0x3FF))); } else unit((WCHAR)c);
      break;
    case K_BACK: tap(VK_BACK, 0); break;
    case K_ENTER: tap(VK_RETURN, 0); break;
    case K_TAB: tap(VK_TAB, 0); break;
    case K_ESC: tap(VK_ESCAPE, 0); break;
    case K_UP: tap(VK_UP, KEYEVENTF_EXTENDEDKEY); break;
    case K_DOWN: tap(VK_DOWN, KEYEVENTF_EXTENDEDKEY); break;
    default: break;
  }
}
void sys_left(int n) { while (n-- > 0) tap(VK_LEFT, KEYEVENTF_EXTENDEDKEY); }
static WCHAR *wide(const char *s) {
  int n = MultiByteToWideChar(CP_UTF8, 0, s, -1, NULL, 0);
  WCHAR *w = malloc((size_t)n * sizeof(WCHAR));
  MultiByteToWideChar(CP_UTF8, 0, s, -1, w, n);
  return w;
}
int sys_types(const char *s) { (void)s; return 1; }
int sys_command(const char *cmd, char *rest) { (void)cmd; (void)rest; return 0; }
void sys_type(const char *s) { WCHAR *w = wide(s); for (WCHAR *p = w; *p; p++) unit(*p); free(w); }

/* ---------- The clipboard, borrowed for longer texts ---------- */

static HWND owner;
static struct { UINT format; HGLOBAL data; } saved[64];
static int saved_n; static DWORD ours; static int borrowed;

static int open_clipboard(void) {
  for (int i = 0; i < 25; i++) { if (OpenClipboard(owner)) return 1; Sleep(10); }
  return 0;
}
static HGLOBAL copy_of(HGLOBAL h) {
  SIZE_T n = GlobalSize(h); void *from = GlobalLock(h);
  HGLOBAL c = from && n ? GlobalAlloc(GMEM_MOVEABLE, n) : NULL;
  if (c) { memcpy(GlobalLock(c), from, n); GlobalUnlock(c); }
  if (from) GlobalUnlock(h);
  return c;
}
static int plain_memory(UINT f) { // the rest are drawings and live objects, which can't be copied as bytes
  if (f == CF_BITMAP || f == CF_PALETTE || f == CF_METAFILEPICT || f == CF_ENHMETAFILE || f == CF_OWNERDISPLAY) return 0;
  if (f >= CF_DSPTEXT && f <= CF_GDIOBJLAST) return 0;
  WCHAR name[64] = L"";
  if (f >= 0xC000 && GetClipboardFormatNameW(f, name, 64) && (!wcscmp(name, L"DataObject") || !wcscmp(name, L"Ole Private Data"))) return 0;
  return 1;
}
static void mark(const WCHAR *name) { // keeps the text out of clipboard history and its cloud copy
  HGLOBAL h = GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, sizeof(DWORD));
  if (h && !SetClipboardData(RegisterClipboardFormatW(name), h)) GlobalFree(h);
}
void sys_paste(const char *s) {
  borrowed = 0;
  if (!open_clipboard()) return;
  saved_n = 0;
  for (UINT f = 0; saved_n < 64 && (f = EnumClipboardFormats(f));) {
    HGLOBAL h = plain_memory(f) ? GetClipboardData(f) : NULL, c = h ? copy_of(h) : NULL;
    if (c) { saved[saved_n].format = f; saved[saved_n++].data = c; }
  }
  EmptyClipboard();
  size_t len = strlen(s), n = 0; char *crlf = malloc(len * 2 + 1);
  for (; *s; s++) { if (*s == '\n') crlf[n++] = '\r'; crlf[n++] = *s; }
  crlf[n] = 0;
  WCHAR *w = wide(crlf); size_t bytes = (wcslen(w) + 1) * sizeof(WCHAR);
  HGLOBAL h = GlobalAlloc(GMEM_MOVEABLE, bytes);
  memcpy(GlobalLock(h), w, bytes); GlobalUnlock(h);
  SetClipboardData(CF_UNICODETEXT, h);
  mark(L"ExcludeClipboardContentFromMonitorProcessing"); mark(L"CanIncludeInClipboardHistory"); mark(L"CanUploadToCloudClipboard");
  CloseClipboard();
  ours = GetClipboardSequenceNumber(); borrowed = 1;
  free(w); free(crlf);
  press(VK_LCONTROL, 0, 0); tap('V', 0); press(VK_LCONTROL, 0, KEYEVENTF_KEYUP);
}
void sys_after_paste(void) {
  if (!borrowed) return;
  // Copied something new meanwhile? Then that stays.
  if (GetClipboardSequenceNumber() == ours && open_clipboard()) {
    EmptyClipboard();
    for (int i = 0; i < saved_n; i++) if (SetClipboardData(saved[i].format, saved[i].data)) saved[i].data = NULL;
    CloseClipboard();
  }
  for (int i = 0; i < saved_n; i++) if (saved[i].data) GlobalFree(saved[i].data);
  saved_n = 0; borrowed = 0;
}

/* ---------- Looking at the text field ---------- */

static IUIAutomation *uia;

void sys_worker(void) {
  CoInitializeEx(NULL, COINIT_MULTITHREADED);
  if (FAILED(CoCreateInstance(&CLSID_CUIAutomation, NULL, CLSCTX_INPROC_SERVER, &IID_IUIAutomation, (void **)&uia))) uia = NULL;
  IUIAutomation2 *two; // an app that hangs must not hold up typing
  if (uia && SUCCEEDED(IUIAutomation_QueryInterface(uia, &IID_IUIAutomation2, (void **)&two))) {
    IUIAutomation2_put_ConnectionTimeout(two, 300); IUIAutomation2_put_TransactionTimeout(two, 300);
    IUIAutomation2_Release(two);
  }
  // The first question takes the longest, so it isn't left for the first shortcut
  IUIAutomationElement *any = NULL;
  if (uia && SUCCEEDED(IUIAutomation_GetFocusedElement(uia, &any)) && any) { BOOL b; IUIAutomationElement_get_CurrentIsPassword(any, &b); IUIAutomationElement_Release(any); }
  owner = CreateWindowExW(0, L"STATIC", L"Snipo", 0, 0, 0, 0, 0, HWND_MESSAGE, NULL, GetModuleHandleW(NULL), NULL);
}
static void rect_to(Spot *o, double x, double y, double h) { if (h > 0 && h < 300 && MonitorFromPoint((POINT){ (LONG)x, (LONG)y }, MONITOR_DEFAULTTONULL)) { o->found = 1; o->x = x; o->y = y; o->h = h; } }

static void ask_uia(Spot *o) {
  IUIAutomationElement *el = NULL;
  if (!uia || FAILED(IUIAutomation_GetFocusedElement(uia, &el)) || !el) return;
  BOOL secret = FALSE;
  if (SUCCEEDED(IUIAutomationElement_get_CurrentIsPassword(el, &secret)) && secret) o->secure = 1;
  IUIAutomationTextPattern *tp = NULL; IUIAutomationTextRangeArray *sel = NULL; IUIAutomationTextRange *r = NULL, *b = NULL;
  if (!o->secure && SUCCEEDED(IUIAutomationElement_GetCurrentPatternAs(el, UIA_TextPatternId, &IID_IUIAutomationTextPattern, (void **)&tp)) && tp
    && SUCCEEDED(IUIAutomationTextPattern_GetSelection(tp, &sel)) && sel && SUCCEEDED(IUIAutomationTextRangeArray_GetElement(sel, 0, &r)) && r
    && SUCCEEDED(IUIAutomationTextRange_Clone(r, &b)) && b) {
    int moved = 0; BSTR text = NULL;
    if (SUCCEEDED(IUIAutomationTextRange_MoveEndpointByUnit(b, TextPatternRangeEndpoint_Start, TextUnit_Character, -70, &moved))
      && SUCCEEDED(IUIAutomationTextRange_GetText(b, 400, &text)) && text) {
      char *u = malloc(SysStringLen(text) * 3 + 1); int n = WideCharToMultiByte(CP_UTF8, 0, text, -1, u, (int)SysStringLen(text) * 3 + 1, NULL, NULL);
      cp_t all[400]; extern int from_utf8(const char *, cp_t *, int);
      int c = n ? from_utf8(u, all, 400) : 0, from = c > 80 ? c - 80 : 0;
      o->n = c - from; memcpy(o->before, all + from, sizeof(cp_t) * (size_t)o->n);
      for (int i = 0; i < o->n; i++) if (o->before[i] == '\r') o->before[i] = '\n';
      free(u);
    }
    SysFreeString(text);
    SAFEARRAY *a = NULL;
    // The last character before the caret; a caret itself has no size
    if (!o->found && moved && SUCCEEDED(IUIAutomationTextRange_MoveEndpointByUnit(b, TextPatternRangeEndpoint_Start, TextUnit_Character, -moved - 1, &moved))
      && SUCCEEDED(IUIAutomationTextRange_GetBoundingRectangles(b, &a)) && a) {
      double *v; LONG top = -1; SafeArrayGetUBound(a, 1, &top);
      if (top >= 3 && SUCCEEDED(SafeArrayAccessData(a, (void **)&v))) { rect_to(o, v[top - 3] + v[top - 1], v[top - 2], v[top]); SafeArrayUnaccessData(a); }
      SafeArrayDestroy(a);
    }
  }
  RECT box;
  if (!o->found && SUCCEEDED(IUIAutomationElement_get_CurrentBoundingRectangle(el, &box))) {
    rect_to(o, box.left, box.top, box.bottom - box.top);
    // A tall field: the pointer is a good guess if it is in there, else the field's top
    POINT p; if (!o->found && GetCursorPos(&p) && !PtInRect(&box, p)) rect_to(o, box.left + 24, box.top, 24);
  }
  if (b) IUIAutomationTextRange_Release(b);
  if (r) IUIAutomationTextRange_Release(r);
  if (sel) IUIAutomationTextRangeArray_Release(sel);
  if (tp) IUIAutomationTextPattern_Release(tp);
  IUIAutomationElement_Release(el);
}
void sys_look(Spot *o) {
  HWND w = GetForegroundWindow();
  if (w && IsHungAppWindow(w)) return; // it would keep us waiting
  GUITHREADINFO g = { .cbSize = sizeof g };
  if (w && GetGUIThreadInfo(GetWindowThreadProcessId(w, NULL), &g)) {
    if (g.hwndCaret && g.rcCaret.bottom > g.rcCaret.top) {
      POINT p = { g.rcCaret.left, g.rcCaret.top };
      ClientToScreen(g.hwndCaret, &p); rect_to(o, p.x, p.y, g.rcCaret.bottom - g.rcCaret.top);
    }
    WCHAR cls[32] = L"";
    if (g.hwndFocus && GetClassNameW(g.hwndFocus, cls, 32) && !_wcsicmp(cls, L"Edit") && (GetWindowLongW(g.hwndFocus, GWL_STYLE) & ES_PASSWORD)) { o->secure = 1; return; }
  }
  if (!o->found && w) { // browsers and many newer apps draw their own caret but report it here
    IAccessible *a = NULL; VARIANT self; VariantInit(&self); self.vt = VT_I4; self.lVal = CHILDID_SELF; LONG x, y, cw, ch;
    if (SUCCEEDED(AccessibleObjectFromWindow(g.hwndFocus ? g.hwndFocus : w, (DWORD)OBJID_CARET, &IID_IAccessible, (void **)&a)) && a) {
      if (IAccessible_accLocation(a, &x, &y, &cw, &ch, self) == S_OK && (x || y)) rect_to(o, x, y, ch);
      IAccessible_Release(a);
    }
  }
  ask_uia(o);
}

/* ---------- Start ---------- */

void sys_sleep(int ms) { Sleep((DWORD)ms); }
double sys_now(void) { return (double)GetTickCount64() / 1000; }

int main(void) {
  // Coordinates in real pixels on every screen
  SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
  eng_start();
  SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_HIGHEST);
  if (!hook()) { puts("failed"); return 1; }
  SetTimer(NULL, 0, 3000, check);
  puts("ready"); fflush(stdout);
  MSG m;
  while (GetMessageW(&m, NULL, 0, 0) > 0) DispatchMessageW(&m);
  return 0;
}
