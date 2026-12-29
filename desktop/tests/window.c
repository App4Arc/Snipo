// Windows: a text box and a password box for keys.mjs. Contents go to standard output;
// standard input takes "type <ms> <text>", "key <name>..." and "click <box|secret|x y>".
#include <windows.h>
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
static HWND e, p; static WCHAR last[4096], last2[512];
static void tell(const char *n, const WCHAR *w) { char u[9000]; WideCharToMultiByte(CP_UTF8, 0, w, -1, u, 9000, 0, 0); printf("%s ", n); for (char *c = u; *c; c++) if (*c == '\n') printf("\\n"); else if (*c != '\r') putchar(*c); putchar('\n'); fflush(stdout); }
static LRESULT CALLBACK proc(HWND h, UINT m, WPARAM w, LPARAM l) {
  if (m == WM_SETFOCUS) SetFocus(e);
  if (m == WM_DESTROY) PostQuitMessage(0);
  if (m == WM_TIMER) { WCHAR b[4096]; GetWindowTextW(e, b, 4096); if (wcscmp(b, last)) { wcscpy(last, b); tell("text", b); } GetWindowTextW(p, b, 512); if (wcscmp(b, last2)) { wcscpy(last2, b); tell("secret", b); } }
  return DefWindowProcW(h, m, w, l);
}
static void vk(WORD k, int up) { INPUT i = { .type = INPUT_KEYBOARD }; i.ki.wVk = k; i.ki.wScan = (WORD)MapVirtualKeyW(k, 0); i.ki.dwFlags = (up ? KEYEVENTF_KEYUP : 0) | (k >= VK_PRIOR && k <= VK_DELETE ? KEYEVENTF_EXTENDEDKEY : 0); SendInput(1, &i, sizeof i); }
static WORD named(const char *s) { return !strcmp(s, "ctrl") ? VK_CONTROL : !strcmp(s, "shift") ? VK_SHIFT : !strcmp(s, "Return") ? VK_RETURN : !strcmp(s, "BackSpace") ? VK_BACK : !strcmp(s, "Escape") ? VK_ESCAPE : !strcmp(s, "Tab") ? VK_TAB : !strcmp(s, "Down") ? VK_DOWN : !strcmp(s, "Home") ? VK_HOME : !strcmp(s, "End") ? VK_END : !strcmp(s, "Delete") ? VK_DELETE : (WORD)(s[0] - 32); }
static DWORD WINAPI orders(void *x) {
  (void)x; char l[1000];
  while (fgets(l, sizeof l, stdin)) {
    l[strcspn(l, "\r\n")] = 0;
    if (!strncmp(l, "type ", 5)) { char *t = strchr(l + 5, ' '); int gap = atoi(l + 5); for (t++; *t; t++) { SHORT k = VkKeyScanA(*t); int s = k >> 8 & 1; if (s) vk(VK_SHIFT, 0); vk(k & 255, 0); vk(k & 255, 1); if (s) vk(VK_SHIFT, 1); Sleep(gap); } }
    if (!strncmp(l, "key ", 4)) for (char *k = strtok(l + 4, " "); k; k = strtok(NULL, " ")) { WORD v[5]; int n = 0; char *q = k; for (char *d; (d = strchr(q, '+')); q = d + 1) { *d = 0; v[n++] = named(q); } v[n++] = named(q); for (int i = 0; i < n; i++) vk(v[i], 0); for (int i = n; i--;) vk(v[i], 1); Sleep(40); }
    if (!strncmp(l, "click ", 6)) { RECT r; int x, y; GetWindowRect(l[6] == 's' ? p : e, &r); if (sscanf(l + 6, "%d %d", &x, &y) == 2) SetCursorPos(x, y); else SetCursorPos(r.right - 30, (r.top + r.bottom) / 2); INPUT i[2] = { { .type = INPUT_MOUSE }, { .type = INPUT_MOUSE } }; i[0].mi.dwFlags = MOUSEEVENTF_LEFTDOWN; i[1].mi.dwFlags = MOUSEEVENTF_LEFTUP; SendInput(2, i, sizeof *i); }
    puts("done"); fflush(stdout);
  }
  ExitProcess(0);
}
int main(void) {
  WNDCLASSW c = { .lpfnWndProc = proc, .lpszClassName = L"T", .hbrBackground = (HBRUSH)6, .hCursor = LoadCursor(0, IDC_ARROW) }; RegisterClassW(&c);
  HWND w = CreateWindowW(L"T", L"Box", WS_OVERLAPPEDWINDOW | WS_VISIBLE, 40, 40, 600, 400, 0, 0, 0, 0);
  e = CreateWindowW(L"EDIT", L"", WS_CHILD | WS_VISIBLE | WS_BORDER | ES_MULTILINE, 10, 10, 560, 200, w, 0, 0, 0);
  p = CreateWindowW(L"EDIT", L"", WS_CHILD | WS_VISIBLE | WS_BORDER | ES_PASSWORD, 10, 230, 300, 30, w, 0, 0, 0);
  SetWindowPos(w, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE); SetForegroundWindow(w); SetFocus(e); SetTimer(w, 1, 40, 0); MSG m;
  CreateThread(0, 0, orders, 0, 0, 0);
  while (GetMessageW(&m, 0, 0, 0) > 0) { TranslateMessage(&m); DispatchMessageW(&m); }
}
