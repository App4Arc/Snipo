// Mac: an event tap to see keys, Quartz events to press them, and the
// Accessibility API to look at the text field. All three need the user's permission.
#include "keys.h"
#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>
#import <Carbon/Carbon.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#define MINE 0x534E4950 // marks the keys we press ourselves

static CFMachPortRef tap;
static CGEventSourceRef source;
static _Atomic pid_t front;
static _Atomic CGKeyCode key_v = kVK_ANSI_V;
int from_utf8(const char *s, cp_t *out, int max);

/* ---------- Keys coming in ---------- */

static void follow(CGEventRef e) {
  pid_t pid = (pid_t)CGEventGetIntegerValueField(e, kCGEventTargetUnixProcessID);
  if (pid == front || pid <= 0) return;
  front = pid;
  NSString *name = [NSRunningApplication runningApplicationWithProcessIdentifier:pid].localizedName;
  eng_app(name ? name.UTF8String : "");
}
static CGEventRef on_event(CGEventTapProxy proxy, CGEventType type, CGEventRef e, void *unused) {
  (void)proxy; (void)unused;
  if (type == kCGEventTapDisabledByTimeout || type == kCGEventTapDisabledByUserInput) {
    if (!AXIsProcessTrusted()) exit(0); // the permission was taken back
    CGEventTapEnable(tap, true);
    return e;
  }
  if (CGEventGetIntegerValueField(e, kCGEventSourceUserData) == MINE) return e;
  if (type != kCGEventKeyDown) { eng_click(); return e; }
  @autoreleasepool {
    follow(e);
    CGEventFlags f = CGEventGetFlags(e);
    int command = (f & (kCGEventFlagMaskCommand | kCGEventFlagMaskControl)) != 0;
    int option = (f & kCGEventFlagMaskAlternate) != 0, shift = (f & kCGEventFlagMaskShift) != 0;
    Key key = { K_OTHER, 0, !command && !option && !shift };
    UniChar text[8]; UniCharCount n = 0;
    switch (CGEventGetIntegerValueField(e, kCGKeyboardEventKeycode)) {
      case kVK_Delete: key.kind = K_BACK; break;
      case kVK_Return: case kVK_ANSI_KeypadEnter: key.kind = K_ENTER; break;
      case kVK_Tab: key.kind = K_TAB; break;
      case kVK_Escape: key.kind = K_ESC; break;
      case kVK_UpArrow: key.kind = K_UP; break;
      case kVK_DownArrow: key.kind = K_DOWN; break;
      default:
        if (command) break;
        CGEventKeyboardGetUnicodeString(e, 8, &n, text);
        if (!n) return e; // an accent waiting for its letter
        if (text[0] >= 0xF700 && text[0] <= 0xF8FF) break; // arrows, F keys
        if (text[0] >= 32 && text[0] != 127) {
          key.kind = K_CHAR; key.cp = text[0];
          if (n > 1 && CFStringIsSurrogateHighCharacter(text[0]) && CFStringIsSurrogateLowCharacter(text[1])) key.cp = CFStringGetLongCharacterForSurrogatePair(text[0], text[1]);
        }
    }
    return eng_key(key) ? NULL : e;
  }
}

/* ---------- Pressing keys ---------- */

static void post(CGKeyCode code, CGEventFlags flags, const UniChar *text, size_t n) {
  for (int down = 1; down >= 0; down--) {
    CGEventRef e = CGEventCreateKeyboardEvent(source, code, down);
    CGEventSetFlags(e, flags); // a Shift still held must not count
    if (n) CGEventKeyboardSetUnicodeString(e, n, text);
    CGEventSetIntegerValueField(e, kCGEventSourceUserData, MINE);
    CGEventPost(kCGSessionEventTap, e);
    CFRelease(e);
    usleep(1200); // some apps lose keys that come any faster
  }
}
void sys_begin(void) {}
void sys_end(void) {}
void sys_send(Kind kind, cp_t c) {
  UniChar u[2]; size_t n;
  switch (kind) {
    case K_CHAR: n = CFStringGetSurrogatePairForLongCharacter(c, u) ? 2 : 1; if (n == 1) u[0] = (UniChar)c; post(c == ' ' ? kVK_Space : 0, 0, u, n); break;
    case K_BACK: post(kVK_Delete, 0, NULL, 0); break;
    case K_ENTER: post(kVK_Return, 0, NULL, 0); break;
    case K_TAB: post(kVK_Tab, 0, NULL, 0); break;
    case K_ESC: post(kVK_Escape, 0, NULL, 0); break;
    case K_UP: post(kVK_UpArrow, kCGEventFlagMaskNumericPad | kCGEventFlagMaskSecondaryFn, NULL, 0); break;
    case K_DOWN: post(kVK_DownArrow, kCGEventFlagMaskNumericPad | kCGEventFlagMaskSecondaryFn, NULL, 0); break;
    default: break;
  }
}
void sys_left(int n) { while (n-- > 0) post(kVK_LeftArrow, kCGEventFlagMaskNumericPad | kCGEventFlagMaskSecondaryFn, NULL, 0); }
int sys_types(const char *s) { (void)s; return 1; }
int sys_command(const char *cmd, char *rest) { (void)cmd; (void)rest; return 0; }
void sys_type(const char *s) {
  @autoreleasepool {
    NSString *t = @(s); NSUInteger at = 0;
    while (at < t.length) { // one event carries up to 20 units; don't cut an emoji in two
      NSUInteger end = MIN(at + 16, t.length); UniChar u[20];
      if (end < t.length) { NSRange r = [t rangeOfComposedCharacterSequenceAtIndex:end]; if (r.location > at) end = r.location; else end = MIN(at + 20, t.length); }
      [t getCharacters:u range:NSMakeRange(at, end - at)];
      post(0, 0, u, end - at);
      at = end;
    }
  }
}

/* ---------- The clipboard, borrowed for longer texts ---------- */

static NSArray<NSPasteboardItem *> *saved; static NSInteger ours;

void sys_paste(const char *s) {
  @autoreleasepool {
    NSPasteboard *b = NSPasteboard.generalPasteboard;
    NSMutableArray *keep = [NSMutableArray new];
    for (NSPasteboardItem *i in b.pasteboardItems) {
      NSPasteboardItem *c = [NSPasteboardItem new];
      for (NSPasteboardType t in i.types) { NSData *d = [i dataForType:t]; if (d) [c setData:d forType:t]; }
      [keep addObject:c];
    }
    saved = keep;
    NSPasteboardItem *mine = [NSPasteboardItem new];
    [mine setString:@(s) forType:NSPasteboardTypeString];
    // Clipboard history apps know to skip these (nspasteboard.org)
    [mine setString:@"" forType:@"org.nspasteboard.TransientType"];
    [mine setString:@"" forType:@"org.nspasteboard.ConcealedType"];
    [b prepareForNewContentsWithOptions:NSPasteboardContentsCurrentHostOnly]; // not to other devices
    [b writeObjects:@[mine]];
    ours = b.changeCount;
    // Naming the letter as well would make menus ignore it
    post(key_v, kCGEventFlagMaskCommand, NULL, 0);
  }
}
void sys_after_paste(void) {
  @autoreleasepool {
    NSPasteboard *b = NSPasteboard.generalPasteboard;
    if (b.changeCount == ours) { [b clearContents]; if (saved.count) [b writeObjects:saved]; } // else something new was copied, which stays
    saved = nil;
  }
}
// Command+V is a letter, and letters move with the keyboard layout
static void find_v(void) {
  TISInputSourceRef s = TISCopyCurrentKeyboardLayoutInputSource();
  CFDataRef d = s ? TISGetInputSourceProperty(s, kTISPropertyUnicodeKeyLayoutData) : NULL;
  key_v = kVK_ANSI_V;
  if (d) for (CGKeyCode k = 0; k < 50; k++) {
    UInt32 dead = 0; UniChar u[4]; UniCharCount n = 0;
    // With Command held, as some layouts switch to QWERTY then
    UCKeyTranslate((const UCKeyboardLayout *)CFDataGetBytePtr(d), k, kUCKeyActionDown, (cmdKey >> 8) & 0xFF, LMGetKbdType(), kUCKeyTranslateNoDeadKeysMask, &dead, 4, &n, u);
    if (n == 1 && u[0] == 'v') { key_v = k; break; }
  }
  if (s) CFRelease(s);
}
static void layout_changed(CFNotificationCenterRef c, void *o, CFNotificationName n, const void *x, CFDictionaryRef i) {
  (void)c; (void)o; (void)n; (void)x; (void)i; find_v();
}

/* ---------- Looking at the text field ---------- */

static AXUIElementRef everything;
void sys_worker(void) { everything = AXUIElementCreateSystemWide(); AXUIElementSetMessagingTimeout(everything, 0.3f); }

static CFTypeRef get(AXUIElementRef el, CFStringRef what) { CFTypeRef v = NULL; return AXUIElementCopyAttributeValue(el, what, &v) == kAXErrorSuccess ? v : NULL; }
static CFTypeRef ask(AXUIElementRef el, CFStringRef what, CFRange r) {
  AXValueRef range = AXValueCreate(kAXValueTypeCFRange, &r); CFTypeRef v = NULL;
  AXError e = AXUIElementCopyParameterizedAttributeValue(el, what, range, &v);
  CFRelease(range);
  return e == kAXErrorSuccess ? v : NULL;
}
// Apps made with Electron (Slack, VS Code, Discord) describe their text only when asked this way
static void wake_up(pid_t pid) {
  static pid_t done; if (pid <= 0 || pid == done) return;
  done = pid;
  AXUIElementRef a = AXUIElementCreateApplication(pid); AXUIElementSetMessagingTimeout(a, 0.3f);
  AXUIElementSetAttributeValue(a, CFSTR("AXManualAccessibility"), kCFBooleanTrue);
  CFRelease(a);
}
void sys_look(Spot *o) {
  if (IsSecureEventInputEnabled()) { o->secure = 1; return; }
  @autoreleasepool {
    AXUIElementRef el = (AXUIElementRef)get(everything, kAXFocusedUIElementAttribute);
    pid_t pid = front; double since = sys_now();
    if (!el && pid > 0) { // some apps only answer when asked themselves
      AXUIElementRef a = AXUIElementCreateApplication(pid); AXUIElementSetMessagingTimeout(a, 0.3f);
      el = (AXUIElementRef)get(a, kAXFocusedUIElementAttribute);
      CFRelease(a);
    }
    if (!el) { wake_up(pid); return; }
    AXUIElementSetMessagingTimeout(el, 0.3f);
    CFTypeRef sub = get(el, kAXSubroleAttribute);
    if (sub && CFGetTypeID(sub) == CFStringGetTypeID() && CFEqual(sub, kAXSecureTextFieldSubrole)) o->secure = 1;
    if (sub) CFRelease(sub);
    CFTypeRef sel = o->secure ? NULL : get(el, kAXSelectedTextRangeAttribute); CFRange r;
    if (sel && CFGetTypeID(sel) == AXValueGetTypeID() && AXValueGetValue(sel, kAXValueTypeCFRange, &r) && r.length == 0 && r.location > 0) {
      CFIndex n = MIN(r.location, 70);
      CFTypeRef text = ask(el, kAXStringForRangeParameterizedAttribute, CFRangeMake(r.location - n, n));
      if (text && CFGetTypeID(text) == CFStringGetTypeID()) {
        cp_t all[80]; const char *u = ((__bridge NSString *)text).UTF8String;
        o->n = u ? from_utf8(u, all, 80) : -1;
        if (o->n > 0) memcpy(o->before, all, sizeof(cp_t) * (size_t)o->n);
      }
      if (text) CFRelease(text);
      // The last character before the caret; a caret itself often has no size
      CFTypeRef box = ask(el, kAXBoundsForRangeParameterizedAttribute, CFRangeMake(r.location - 1, 1)); CGRect b;
      if (box && CFGetTypeID(box) == AXValueGetTypeID() && AXValueGetValue(box, kAXValueTypeCGRect, &b) && b.size.height > 0 && b.size.height < 300 && (b.origin.x || b.origin.y)) {
        o->found = 1; o->x = b.origin.x + b.size.width; o->y = b.origin.y; o->h = b.size.height;
      }
      if (box) CFRelease(box);
    }
    if (sel) CFRelease(sel);
    if (!o->found) wake_up(pid);
    int ask_box = !o->found && !o->secure && sys_now() - since < .5; // a slow app: don't keep the list waiting
    CFTypeRef pos = ask_box ? get(el, kAXPositionAttribute) : NULL, size = ask_box ? get(el, kAXSizeAttribute) : NULL; CGPoint p; CGSize s;
    if (pos && size && CFGetTypeID(pos) == AXValueGetTypeID() && CFGetTypeID(size) == AXValueGetTypeID() && AXValueGetValue(pos, kAXValueTypeCGPoint, &p) && AXValueGetValue(size, kAXValueTypeCGSize, &s) && s.height > 0) {
      // In a tall field the pointer is a good guess if it is in there, else the field's top
      CGEventRef now = CGEventCreate(NULL); CGPoint at = now ? CGEventGetLocation(now) : p; if (now) CFRelease(now);
      if (s.height < 300) { o->found = 1; o->x = p.x; o->y = p.y; o->h = s.height; }
      else if (!CGRectContainsPoint((CGRect){ p, s }, at)) { o->found = 1; o->x = p.x + 24; o->y = p.y; o->h = 24; }
    }
    if (pos) CFRelease(pos);
    if (size) CFRelease(size);
    CFRelease(el);
  }
}

/* ---------- Start ---------- */

// After sleep or a busy moment macOS may leave the tap switched off
static void check(CFRunLoopTimerRef t, void *unused) {
  (void)t; (void)unused;
  if (CGEventTapIsEnabled(tap)) return;
  if (!AXIsProcessTrusted()) exit(0);
  CGEventTapEnable(tap, true);
}

void sys_sleep(int ms) { usleep((useconds_t)ms * 1000); }
double sys_now(void) { return CFAbsoluteTimeGetCurrent(); }

int main(void) {
  @autoreleasepool {
    source = CGEventSourceCreate(kCGEventSourceStatePrivate);
    CGEventMask mask = CGEventMaskBit(kCGEventKeyDown) | CGEventMaskBit(kCGEventLeftMouseDown) | CGEventMaskBit(kCGEventRightMouseDown) | CGEventMaskBit(kCGEventOtherMouseDown);
    tap = CGEventTapCreate(kCGSessionEventTap, kCGHeadInsertEventTap, kCGEventTapOptionDefault, mask, on_event, NULL);
    if (!tap) { puts("failed"); return 1; }
    CFRunLoopSourceRef s = CFMachPortCreateRunLoopSource(NULL, tap, 0);
    CFRunLoopAddSource(CFRunLoopGetMain(), s, kCFRunLoopCommonModes);
    CFRunLoopAddTimer(CFRunLoopGetMain(), CFRunLoopTimerCreate(NULL, CFAbsoluteTimeGetCurrent() + 2, 2, 0, 0, check, NULL), kCFRunLoopCommonModes);
    find_v();
    CFNotificationCenterAddObserver(CFNotificationCenterGetDistributedCenter(), NULL, layout_changed, kTISNotifySelectedKeyboardInputSourceChanged, NULL, CFNotificationSuspensionBehaviorDeliverImmediately);
    eng_start();
    puts("ready"); fflush(stdout);
  }
  CFRunLoopRun();
  return 0;
}
