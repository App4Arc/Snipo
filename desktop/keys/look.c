// Linux: what the desktop knows and the keyboard doesn't. No special rights.
//   front <app>                                   the app in front changed
//   layout <layouts> <variants> <options> <group>
//   spot <n> ...                                  answers "look <n>" (see linux.c)
// "twins" on standard input: the new keyboards are there and need the person's layout (X11).
#include <X11/XKBlib.h>
#include <X11/Xatom.h>
#include <X11/Xutil.h>
#include <atspi/atspi.h>
#include <gio/gio.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static Display *x; static int wayland, xkb_event;
static AtspiAccessible *focused;

static void say(const char *s) { puts(s); fflush(stdout); }
static char *escaped(const char *s) {
  GString *o = g_string_new(NULL);
  for (; *s; s++) if (*s == '\n') g_string_append(o, "\\n"); else if (*s == '\t') g_string_append(o, "\\t"); else if (*s == '\\') g_string_append(o, "\\\\"); else if (*s != '\r') g_string_append_c(o, *s);
  return g_string_free(o, FALSE);
}

/* ---------- The app in front ---------- */

static void front(const char *name) {
  static char *was; char *low = g_utf8_strdown(name ? name : "", -1), *e = escaped(low);
  if (g_strcmp0(was, e)) { char *l = g_strdup_printf("front\t%s", e); say(l); g_free(l); g_free(was); was = g_strdup(e); }
  g_free(low); g_free(e);
}
static int quiet_x(Display *d, XErrorEvent *e) { (void)d; (void)e; return 0; } // windows close while we ask
static void front_x(void) {
  Atom type; int format; unsigned long n = 0, rest; unsigned char *v = NULL; Window w = 0;
  if (XGetWindowProperty(x, DefaultRootWindow(x), XInternAtom(x, "_NET_ACTIVE_WINDOW", False), 0, 1, False, XA_WINDOW, &type, &format, &n, &rest, &v) == Success && v && n) w = (Window)*(unsigned long *)v;
  if (v) XFree(v);
  XClassHint c = { NULL, NULL };
  if (w && XGetClassHint(x, w, &c)) front(c.res_class && *c.res_class ? c.res_class : c.res_name); else front("");
  if (c.res_class) XFree(c.res_class);
  if (c.res_name) XFree(c.res_name);
}

/* ---------- The keyboard layout ---------- */

static char *names[5]; // X11: rules, model, layouts, variants, options
static void layout(const char *l, const char *v, const char *o, int g) {
  static char *was; char *now = g_strdup_printf("layout\t%s\t%s\t%s\t%d", l ? l : "", v ? v : "", o ? o : "", g);
  if (g_strcmp0(was, now)) { say(now); g_free(was); was = now; } else g_free(now);
}
static char *setting(const char *file, const char *key) { // KEY=value, KEY="value" or Option "KEY" "value"
  char *text = NULL, *found = NULL;
  if (!g_file_get_contents(file, &text, NULL, NULL)) return NULL;
  char *esc = g_regex_escape_string(key, -1), *re = g_strdup_printf("^\\s*(?:Option\\s+\"%s\"\\s+|%s\\s*=\\s*)\"?([^\"\\n]*)\"?", esc, esc);
  GRegex *r = g_regex_new(re, G_REGEX_MULTILINE, 0, NULL); GMatchInfo *m;
  if (g_regex_match(r, text, 0, &m)) found = g_strstrip(g_match_info_fetch(m, 1));
  g_match_info_free(m); g_regex_unref(r); g_free(esc); g_free(re); g_free(text);
  return found;
}
static void layout_system(void) {
  const char *deb = "/etc/default/keyboard", *conf = "/etc/X11/xorg.conf.d/00-keyboard.conf";
  char *l = setting(deb, "XKBLAYOUT"), *v = setting(deb, "XKBVARIANT"), *o = setting(deb, "XKBOPTIONS");
  if (!l || !*l) { l = setting(conf, "XkbLayout"); v = setting(conf, "XkbVariant"); o = setting(conf, "XkbOptions"); }
  layout(l && *l ? l : "us", v, o, 0);
}
static GSettings *sources;
static void layout_gnome(void) {
  GVariant *mru = g_settings_get_value(sources, "mru-sources"), *all = g_settings_get_value(sources, "sources");
  GVariant *from = g_variant_n_children(mru) ? mru : all; char **o = g_settings_get_strv(sources, "xkb-options");
  if (!g_variant_n_children(from)) layout_system();
  else {
    const char *type, *id; g_variant_get_child(from, 0, "(&s&s)", &type, &id);
    // An input method makes its own text out of the keys, so shortcuts can't be recognised
    if (strcmp(type, "xkb")) layout("", "", "", 0);
    else {
      char **p = g_strsplit(id, "+", 2); GString *s = g_string_new(NULL);
      for (int i = 0; o[i]; i++) if (!g_str_has_prefix(o[i], "grp:")) g_string_append_printf(s, "%s%s", s->len ? "," : "", o[i]);
      layout(p[0], p[1], s->str, 0); g_strfreev(p); g_string_free(s, TRUE);
    }
  }
  g_variant_unref(mru); g_variant_unref(all); g_strfreev(o);
}
static int kde_group;
static void layout_kde(void) {
  char *file = g_build_filename(g_get_user_config_dir(), "kxkbrc", NULL);
  char *use = setting(file, "Use"), *l = setting(file, "LayoutList"), *v = setting(file, "VariantList"), *o = setting(file, "Options");
  if (use && !strcmp(use, "true") && l && *l) layout(l, v, o, kde_group); else layout_system();
  g_free(file); g_free(use); g_free(l); g_free(v); g_free(o);
}
static void kde_changed(GDBusConnection *c, const char *s, const char *p, const char *i, const char *n, GVariant *v, gpointer d) {
  (void)c; (void)s; (void)p; (void)i; (void)n; (void)d;
  if (g_variant_is_of_type(v, G_VARIANT_TYPE("(u)"))) { guint32 g; g_variant_get(v, "(u)", &g); kde_group = (int)g; }
  layout_kde();
}
static void layout_x(void) {
  Atom type; int format; unsigned long n = 0, rest; unsigned char *v = NULL;
  XkbStateRec s; memset(&s, 0, sizeof s); XkbGetState(x, XkbUseCoreKbd, &s);
  if (XGetWindowProperty(x, DefaultRootWindow(x), XInternAtom(x, "_XKB_RULES_NAMES", False), 0, 1024, False, XA_STRING, &type, &format, &n, &rest, &v) != Success || !v || !n) { layout_system(); return; }
  char *p = (char *)v, *end = p + n;
  for (int i = 0; i < 5; i++) { g_free(names[i]); names[i] = g_strdup(p < end ? p : ""); if (p < end) p += strlen(p) + 1; }
  layout(names[2], names[3], names[4], s.group); XFree(v);
}
static void update_layout(void) { if (sources) layout_gnome(); else if (!wayland) layout_x(); }
// A new keyboard starts with the system's layout, not the person's. GNOME sees to that by itself.
static void twins(void) {
  if (wayland || !names[2] || !*names[2]) return;
  GPtrArray *a = g_ptr_array_new(); const char *flag[] = { "-rules", "-model", "-layout", "-variant" };
  g_ptr_array_add(a, "setxkbmap");
  for (int i = 0; i < 4; i++) if (*names[i]) { g_ptr_array_add(a, (char *)flag[i]); g_ptr_array_add(a, names[i]); }
  if (*names[4]) { g_ptr_array_add(a, "-option"); g_ptr_array_add(a, ""); g_ptr_array_add(a, "-option"); g_ptr_array_add(a, names[4]); }
  g_ptr_array_add(a, NULL); g_spawn_async(NULL, (char **)a->pdata, NULL, G_SPAWN_SEARCH_PATH | G_SPAWN_STDOUT_TO_DEV_NULL | G_SPAWN_STDERR_TO_DEV_NULL, NULL, NULL, NULL, NULL);
  g_ptr_array_free(a, TRUE);
}
static gboolean from_x(GIOChannel *c, GIOCondition k, gpointer d) {
  (void)c; (void)k; (void)d; int f = 0, l = 0;
  while (XPending(x)) {
    XEvent e; XNextEvent(x, &e);
    if (e.type == xkb_event) l = 1;
    if (e.type == PropertyNotify) { if (e.xproperty.atom == XInternAtom(x, "_NET_ACTIVE_WINDOW", False)) f = 1; if (e.xproperty.atom == XInternAtom(x, "_XKB_RULES_NAMES", False)) l = 1; }
  }
  if (f) front_x();
  if (l) update_layout();
  return TRUE;
}

/* ---------- The text field ---------- */

static void event(AtspiEvent *e, void *d) {
  (void)d;
  if (g_str_has_prefix(e->type, "object:state-changed:focused")) {
    if (e->detail1) { g_clear_object(&focused); focused = g_object_ref(e->source); }
  }
  if (wayland) {
    if (g_str_has_prefix(e->type, "window:deactivate")) front("");
    else if (g_str_has_prefix(e->type, "window:activate") || e->detail1) {
      AtspiAccessible *a = atspi_accessible_get_application(e->source, NULL);
      if (a) { char *n = atspi_accessible_get_name(a, NULL); front(n); g_free(n); g_object_unref(a); }
    }
  }
  g_boxed_free(ATSPI_TYPE_EVENT, e);
}
static void look(const char *n) {
  int secure = 0, found = 0, known = 0, px = 0, py = 0, h = 0; char *before = NULL;
  AtspiStateSet *s = focused ? atspi_accessible_get_state_set(focused) : NULL;
  if (s && atspi_state_set_contains(s, ATSPI_STATE_FOCUSED)) {
    secure = atspi_accessible_get_role(focused, NULL) == ATSPI_ROLE_PASSWORD_TEXT;
    AtspiText *t = secure ? NULL : atspi_accessible_get_text_iface(focused);
    int at = t ? atspi_text_get_caret_offset(t, NULL) : -1;
    if (at >= 0) {
      before = atspi_text_get_text(t, at > 80 ? at - 80 : 0, at, NULL); known = before != NULL;
      if (!wayland) { // there nobody may know where on the screen a window is
        AtspiRect *r = atspi_text_get_character_extents(t, at ? at - 1 : 0, ATSPI_COORD_TYPE_SCREEN, NULL);
        if (r && r->height > 0 && r->x >= 0 && r->y >= 0 && (r->x || r->y)) { found = 1; px = r->x + (at ? r->width : 0); py = r->y; h = r->height; }
        g_free(r);
      }
    }
    if (!wayland && !found && !secure) {
      AtspiComponent *c = atspi_accessible_get_component_iface(focused); AtspiRect *r = c ? atspi_component_get_extents(c, ATSPI_COORD_TYPE_SCREEN, NULL) : NULL;
      if (r && r->height > 0 && r->x >= 0 && r->y >= 0) {
        // In a tall field the pointer is a good guess if it is in there, else the field's top
        Window a, b; int mx = -1, my = -1, wx, wy; unsigned m; if (x) XQueryPointer(x, DefaultRootWindow(x), &a, &b, &mx, &my, &wx, &wy, &m);
        int inside = mx >= r->x && mx < r->x + r->width && my >= r->y && my < r->y + r->height;
        if (r->height < 60 || !inside) { found = 1; px = r->x + 24; py = r->y; h = MIN(r->height, 24); if (r->height < 60) h = r->height; }
      }
      g_free(r); if (c) g_object_unref(c);
    }
    if (t) g_object_unref(t);
  }
  if (s) g_object_unref(s);
  char *e = escaped(before ? before : ""), *l = g_strdup_printf("spot\t%s\t%d\t%d\t%d\t%d\t%d\t%d\t%s", n, secure, found, px, py, h, known, e);
  say(l); g_free(l); g_free(e); g_free(before);
}
static gboolean command(GIOChannel *c, GIOCondition k, gpointer d) {
  (void)k; (void)d; char *l = NULL; gsize end;
  if (g_io_channel_read_line(c, &l, NULL, &end, NULL) != G_IO_STATUS_NORMAL) exit(0);
  l[end] = 0;
  if (g_str_has_prefix(l, "look\t")) look(l + 5); else if (!strcmp(l, "twins")) twins();
  g_free(l); return TRUE;
}

int main(void) {
  const char *desktop = g_getenv("XDG_CURRENT_DESKTOP"); if (!desktop) desktop = "";
  wayland = g_getenv("WAYLAND_DISPLAY") != NULL;
  GDBusConnection *bus = g_bus_get_sync(G_BUS_TYPE_SESSION, NULL, NULL);
  if (bus) { // many apps describe their text fields only when someone asks for it
    GVariant *r = g_dbus_connection_call_sync(bus, "org.a11y.Bus", "/org/a11y/bus", "org.freedesktop.DBus.Properties", "Set", g_variant_new("(ssv)", "org.a11y.Status", "IsEnabled", g_variant_new_boolean(TRUE)), NULL, G_DBUS_CALL_FLAGS_NONE, 2000, NULL, NULL);
    if (r) g_variant_unref(r);
  }
  if (!wayland && (x = XOpenDisplay(NULL))) {
    XSetErrorHandler(quiet_x); int a, b, c = XkbMajorVersion, m = XkbMinorVersion; XkbQueryExtension(x, &a, &xkb_event, &b, &c, &m);
    XSelectInput(x, DefaultRootWindow(x), PropertyChangeMask);
    XkbSelectEventDetails(x, XkbUseCoreKbd, XkbStateNotify, XkbGroupStateMask, XkbGroupStateMask);
    g_io_add_watch(g_io_channel_unix_new(ConnectionNumber(x)), G_IO_IN, from_x, NULL);
  }
  GSettingsSchemaSource *all = g_settings_schema_source_get_default(); GSettingsSchema *known = NULL;
  if (all && (strstr(desktop, "GNOME") || strstr(desktop, "Unity"))) known = g_settings_schema_source_lookup(all, "org.gnome.desktop.input-sources", TRUE);
  if (known) { sources = g_settings_new("org.gnome.desktop.input-sources"); g_signal_connect(sources, "changed", G_CALLBACK(layout_gnome), NULL); layout_gnome(); }
  else if (x) layout_x();
  else if (wayland && strstr(desktop, "KDE")) {
    if (bus) {
      GVariant *r = g_dbus_connection_call_sync(bus, "org.kde.keyboard", "/Layouts", "org.kde.KeyboardLayouts", "getLayout", NULL, NULL, G_DBUS_CALL_FLAGS_NONE, 1000, NULL, NULL);
      if (r) { if (g_variant_is_of_type(r, G_VARIANT_TYPE("(u)"))) { guint32 g; g_variant_get(r, "(u)", &g); kde_group = (int)g; } g_variant_unref(r); }
      g_dbus_connection_signal_subscribe(bus, NULL, "org.kde.KeyboardLayouts", NULL, "/Layouts", NULL, G_DBUS_SIGNAL_FLAGS_NONE, kde_changed, NULL, NULL);
    }
    layout_kde();
  } else layout_system();
  if (x) front_x();
  GIOChannel *in = g_io_channel_unix_new(0); g_io_channel_set_encoding(in, NULL, NULL); g_io_channel_set_line_term(in, "\n", 1); g_io_add_watch(in, G_IO_IN | G_IO_HUP, command, NULL);
  if (atspi_init() < 2) {
    atspi_set_timeout(200, 1000);
    AtspiEventListener *l = atspi_event_listener_new(event, NULL, NULL);
    const char *what[] = { "object:state-changed:focused", "window:activate", "window:deactivate" };
    for (int i = 0; i < 3; i++) atspi_event_listener_register(l, what[i], NULL);
  }
  g_main_loop_run(g_main_loop_new(NULL, FALSE));
}
