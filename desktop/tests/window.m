// Mac: the same as window.c. clang -fobjc-arc -framework AppKit window.m
#import <AppKit/AppKit.h>
#import <Carbon/Carbon.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>
static NSTextView *e; static NSSecureTextField *p; static NSWindow *w; static NSString *last = @"", *last2 = @"";
static void tell(const char *n, NSString *s) { printf("%s %s\n", n, [s stringByReplacingOccurrencesOfString:@"\n" withString:@"\\n"].UTF8String); fflush(stdout); }
static void press(CGKeyCode k, CGEventFlags f, UniChar c) { for (int d = 1; d >= 0; d--) { CGEventRef v = CGEventCreateKeyboardEvent(NULL, k, d); CGEventSetFlags(v, f); if (c) CGEventKeyboardSetUnicodeString(v, 1, &c); CGEventPost(kCGHIDEventTap, v); CFRelease(v); } }
static void orders(void) {
  char l[1000];
  while (fgets(l, sizeof l, stdin)) {
    l[strcspn(l, "\r\n")] = 0;
    if (!strncmp(l, "type ", 5)) { char *t = strchr(l + 5, ' '); int gap = atoi(l + 5); for (t++; *t; t++) { press(*t == ' ' ? kVK_Space : kVK_ANSI_A, 0, (UniChar)*t); usleep((useconds_t)gap * 1000 + 500); } }
    if (!strncmp(l, "key ", 4)) for (char *k = strtok(l + 4, " "); k; k = strtok(NULL, " ")) {
      CGEventFlags f = 0; if (strstr(k, "ctrl+")) f |= kCGEventFlagMaskCommand; if (strstr(k, "shift+")) f |= kCGEventFlagMaskShift;
      char *q = strrchr(k, '+'); q = q ? q + 1 : k; CGEventFlags pad = kCGEventFlagMaskNumericPad | kCGEventFlagMaskSecondaryFn;
      if (!strcmp(q, "Home")) press(kVK_UpArrow, f | pad, 0); else if (!strcmp(q, "End")) press(kVK_DownArrow, f | pad, 0); // Command+arrows here
      else if (!strcmp(q, "Down")) press(kVK_DownArrow, f | pad, 0); else if (!strcmp(q, "Return")) press(kVK_Return, f, 0); else if (!strcmp(q, "Escape")) press(kVK_Escape, f, 0); else if (!strcmp(q, "Tab")) press(kVK_Tab, f, 0);
      else if (!strcmp(q, "BackSpace") || !strcmp(q, "Delete")) press(kVK_Delete, f, 0); else press(q[0] == 'c' ? kVK_ANSI_C : kVK_ANSI_V, f, 0);
      usleep(60000);
    }
    if (!strncmp(l, "click ", 6)) {
      __block CGPoint at; BOOL s = l[6] == 's';
      dispatch_sync(dispatch_get_main_queue(), ^{ NSView *v = s ? p : (NSView *)e.enclosingScrollView; NSRect r = [w convertRectToScreen:[v convertRect:v.bounds toView:nil]]; at = CGPointMake(NSMaxX(r) - 30, NSMaxY(NSScreen.screens[0].frame) - NSMidY(r)); });
      int x, y; if (sscanf(l + 6, "%d %d", &x, &y) == 2) at = CGPointMake(x, y);
      for (int d = 0; d < 2; d++) { CGEventRef v = CGEventCreateMouseEvent(NULL, d ? kCGEventLeftMouseUp : kCGEventLeftMouseDown, at, kCGMouseButtonLeft); CGEventPost(kCGHIDEventTap, v); CFRelease(v); usleep(30000); }
    }
    puts("done"); fflush(stdout);
  }
  _exit(0);
}
int main(void) { @autoreleasepool {
  NSApplication *a = NSApplication.sharedApplication; [a setActivationPolicy:NSApplicationActivationPolicyRegular];
  // Command+C and V work only through a menu
  NSMenu *bar = [NSMenu new], *edit = [[NSMenu alloc] initWithTitle:@"Edit"]; [edit addItemWithTitle:@"Copy" action:@selector(copy:) keyEquivalent:@"c"]; [edit addItemWithTitle:@"Paste" action:@selector(paste:) keyEquivalent:@"v"];
  [bar addItem:[NSMenuItem new]]; NSMenuItem *i = [NSMenuItem new]; i.submenu = edit; [bar addItem:i]; a.mainMenu = bar;
  w = [[NSWindow alloc] initWithContentRect:NSMakeRect(60, 300, 600, 360) styleMask:NSWindowStyleMaskTitled backing:NSBackingStoreBuffered defer:NO]; w.level = NSFloatingWindowLevel;
  NSScrollView *s = [[NSScrollView alloc] initWithFrame:NSMakeRect(10, 90, 580, 260)]; e = [[NSTextView alloc] initWithFrame:s.bounds]; s.documentView = e; [w.contentView addSubview:s];
  e.automaticSpellingCorrectionEnabled = e.automaticTextReplacementEnabled = e.automaticTextCompletionEnabled = e.automaticQuoteSubstitutionEnabled = NO; e.richText = NO;
  p = [[NSSecureTextField alloc] initWithFrame:NSMakeRect(10, 30, 300, 26)]; [w.contentView addSubview:p];
  [w makeKeyAndOrderFront:nil]; [w makeFirstResponder:e]; [a activateIgnoringOtherApps:YES];
  // Loading the emoji font can hold up a fresh machine for seconds; do that before the test
  e.string = @"é 😀"; [e.layoutManager ensureLayoutForTextContainer:e.textContainer]; [w display]; e.string = @"";
  [NSTimer scheduledTimerWithTimeInterval:0.04 repeats:YES block:^(NSTimer *t) { (void)t; NSString *x = e.string.copy, *y = p.stringValue.copy; if (![x isEqual:last]) { last = x; tell("text", x); } if (![y isEqual:last2]) { last2 = y; tell("secret", y); } }];
  [NSThread detachNewThreadWithBlock:^{ orders(); }];
  [a run];
} }
