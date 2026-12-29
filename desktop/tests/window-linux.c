// Linux: a text box and a password box for keys.mjs, over the whole screen, with a keyboard and a
// mouse of its own (uinput), so the keys take the way of real ones. Same orders as window.c.
#include <fcntl.h>
#include <gtk/gtk.h>
#include <linux/uinput.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
static GtkWidget *w, *e, *p; static int kb, ms;
static void tell(const char *n, const char *s) { printf("%s ", n); for (; *s; s++) if (*s == '\n') printf("\\n"); else putchar(*s); putchar('\n'); fflush(stdout); }
static void changed(GtkTextBuffer *b, void *x) { (void)x; GtkTextIter s, t; gtk_text_buffer_get_bounds(b, &s, &t); char *c = gtk_text_buffer_get_text(b, &s, &t, TRUE); tell("text", c); g_free(c); }
static void changed2(GtkEditable *x, void *y) { (void)y; tell("secret", gtk_entry_get_text(GTK_ENTRY(x))); }
static void ev(int fd, int t, int c, int v) { struct input_event i = { 0 }; i.type = (unsigned short)t; i.code = (unsigned short)c; i.value = v; if (write(fd, &i, sizeof i) < 0) perror("write"); }
static void k(int c, int v) { ev(kb, EV_KEY, c, v); ev(kb, EV_SYN, 0, 0); usleep(400); }
static const char *low = "`1234567890-=qwertyuiop[]\\asdfghjkl;'zxcvbnm,./ ", *up = "~!@#$%^&*()_+QWERTYUIOP{}|ASDFGHJKL:\"ZXCVBNM<>? ";
static const int code[] = { 41, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 43, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 57 };
static int named(const char *s) {
  static const struct { const char *n; int c; } t[] = { { "ctrl", KEY_LEFTCTRL }, { "shift", KEY_LEFTSHIFT }, { "Return", KEY_ENTER }, { "BackSpace", KEY_BACKSPACE }, { "Escape", KEY_ESC }, { "Tab", KEY_TAB }, { "Down", KEY_DOWN }, { "Home", KEY_HOME }, { "End", KEY_END }, { "Delete", KEY_DELETE }, { "CapsLock", KEY_CAPSLOCK } };
  for (unsigned i = 0; i < sizeof t / sizeof *t; i++) if (!strcmp(t[i].n, s)) return t[i].c;
  return code[strchr(low, *s) - low];
}
static gpointer orders(gpointer x) {
  (void)x; char l[1000];
  while (fgets(l, sizeof l, stdin)) {
    l[strcspn(l, "\r\n")] = 0;
    if (!strncmp(l, "type ", 5)) { char *t = strchr(l + 5, ' '); int gap = atoi(l + 5); for (t++; *t; t++) { const char *a = strchr(low, *t), *b = a ? NULL : strchr(up, *t); int c = code[a ? a - low : b - up]; if (b) k(KEY_LEFTSHIFT, 1); k(c, 1); k(c, 0); if (b) k(KEY_LEFTSHIFT, 0); usleep((useconds_t)gap * 1000); } }
    if (!strncmp(l, "key ", 4)) for (char *q = strtok(l + 4, " "); q; q = strtok(NULL, " ")) { int v[5], n = 0; for (char *d; (d = strchr(q, '+')); q = d + 1) { *d = 0; v[n++] = named(q); } v[n++] = named(q); for (int i = 0; i < n; i++) k(v[i], 1); for (int i = n; i--;) k(v[i], 0); usleep(40000); }
    if (!strncmp(l, "click ", 6)) {
      int a = 600, b = l[6] == 's' ? 760 : 300; sscanf(l + 6, "%d %d", &a, &b);
      ev(ms, EV_ABS, ABS_X, a - 5); ev(ms, EV_ABS, ABS_Y, b); ev(ms, EV_SYN, 0, 0); usleep(60000); ev(ms, EV_ABS, ABS_X, a); ev(ms, EV_SYN, 0, 0); usleep(60000);
      ev(ms, EV_KEY, BTN_LEFT, 1); ev(ms, EV_SYN, 0, 0); usleep(30000); ev(ms, EV_KEY, BTN_LEFT, 0); ev(ms, EV_SYN, 0, 0);
    }
    puts("done"); fflush(stdout);
  }
  _exit(0);
}
static int device(const char *name, int mouse) {
  int u = open("/dev/uinput", O_RDWR); struct uinput_setup s = { .id = { .bustype = BUS_USB, .vendor = 1, .product = (__u16)(1 + mouse) } }; strcpy(s.name, name);
  ioctl(u, UI_SET_EVBIT, EV_KEY);
  if (!mouse) { for (int i = 1; i < 200; i++) ioctl(u, UI_SET_KEYBIT, i); ioctl(u, UI_SET_EVBIT, EV_LED); ioctl(u, UI_SET_LEDBIT, LED_CAPSL); ioctl(u, UI_SET_EVBIT, EV_MSC); ioctl(u, UI_SET_MSCBIT, MSC_SCAN); }
  else { ioctl(u, UI_SET_KEYBIT, BTN_LEFT); ioctl(u, UI_SET_KEYBIT, BTN_RIGHT); ioctl(u, UI_SET_EVBIT, EV_ABS); for (int i = 0; i < 2; i++) { struct uinput_abs_setup a = { .code = (__u16)i, .absinfo = { .maximum = i ? 799 : 1279 } }; ioctl(u, UI_SET_ABSBIT, i); ioctl(u, UI_ABS_SETUP, &a); } }
  if (ioctl(u, UI_DEV_SETUP, &s) < 0 || ioctl(u, UI_DEV_CREATE) < 0) { perror("uinput"); exit(1); }
  return u;
}
int main(int n, char **a) {
  kb = device("Test keyboard", 0); ms = device("Test mouse", 1); g_set_prgname("window"); gtk_init(&n, &a);
  w = gtk_window_new(GTK_WINDOW_TOPLEVEL); gtk_window_set_title(GTK_WINDOW(w), "Box"); GtkWidget *v = gtk_box_new(GTK_ORIENTATION_VERTICAL, 0);
  e = gtk_text_view_new(); p = gtk_entry_new(); gtk_entry_set_visibility(GTK_ENTRY(p), FALSE); gtk_entry_set_input_purpose(GTK_ENTRY(p), GTK_INPUT_PURPOSE_PASSWORD); gtk_widget_set_size_request(p, -1, 80);
  gtk_box_pack_start(GTK_BOX(v), e, TRUE, TRUE, 0); gtk_box_pack_start(GTK_BOX(v), p, FALSE, FALSE, 0); gtk_container_add(GTK_CONTAINER(w), v);
  g_signal_connect(gtk_text_view_get_buffer(GTK_TEXT_VIEW(e)), "changed", G_CALLBACK(changed), NULL); g_signal_connect(p, "changed", G_CALLBACK(changed2), NULL);
  gtk_window_fullscreen(GTK_WINDOW(w)); gtk_widget_show_all(w); gtk_widget_grab_focus(e); g_thread_new("orders", orders, NULL); gtk_main();
}
