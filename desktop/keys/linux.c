// Linux, on X11 and Wayland alike: takes the keyboards for itself (evdev), and passes
// everything on through a twin of each (uinput). Installed with the group "input", so it is kept
// small: what needs the desktop (the text field, the clipboard, the layout) is asked of Snipo:
//     look <n>        answered by  spot <n> <secure> <found> <x> <y> <height> <0|1 text known> <text before the caret>
//     clip <n> <text> answered by  clipped <n>        unclip
// Snipo also says:  front <app>    layout <layouts> <variants> <options> <group>    (no layout: hands off)
// If this process ends, for whatever reason, the kernel gives the keyboards back at once.
#include "keys.h"
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <linux/input.h>
#include <linux/uinput.h>
#include <poll.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/inotify.h>
#include <sys/ioctl.h>
#include <time.h>
#include <unistd.h>
#include <xkbcommon/xkbcommon.h>

#define BITS(n) (((n) + 8 * sizeof(long) - 1) / (8 * sizeof(long)))
#define HAS(a, b) ((a)[(b) / (8 * sizeof(long))] >> ((b) % (8 * sizeof(long))) & 1)
#define MAX_DEVICES 64
typedef struct {
  int fd, twin, node;              // twin < 0: only watched (a mouse or touchpad)
  int waiting;                     // to be taken once no key is down on it
  unsigned char down[KEY_CNT];     // 1: passed on, 2: kept
  double touched;
} Device;
static Device devices[MAX_DEVICES]; static int device_n;
static Device *active;             // where the last key came from; our own keys go out there too

// Guards the twins, the layout and everything about modifiers
static pthread_mutex_t K = PTHREAD_MUTEX_INITIALIZER;
static int busy;                   // we are pressing keys: modifiers wait

/* ---------- The layout ---------- */

static struct xkb_context *context; static struct xkb_keymap *keymap; static struct xkb_state *state;
static xkb_layout_index_t group;
typedef struct { cp_t cp; unsigned short code; unsigned char shift, level3; } Place;
static Place *places; static int place_n;
static unsigned short level3_code, v_code = KEY_V;

static int modifier(xkb_keysym_t s) {
  return (s >= XKB_KEY_Shift_L && s <= XKB_KEY_Hyper_R) || (s >= XKB_KEY_ISO_Lock && s <= XKB_KEY_ISO_Last_Group_Lock) || s == XKB_KEY_Mode_switch || s == XKB_KEY_Num_Lock || s == XKB_KEY_Scroll_Lock;
}
static int on(const char *mod) { return xkb_state_mod_name_is_active(state, mod, XKB_STATE_MODS_EFFECTIVE) > 0; }
static void set_group(xkb_layout_index_t g) {
  xkb_mod_mask_t held = 0, latched = xkb_state_serialize_mods(state, XKB_STATE_MODS_LATCHED), locked = xkb_state_serialize_mods(state, XKB_STATE_MODS_LOCKED);
  held = xkb_state_serialize_mods(state, XKB_STATE_MODS_DEPRESSED);
  group = g; xkb_state_update_mask(state, held, latched, locked, 0, 0, g);
}
static void find_places(void) {
  place_n = 0; level3_code = 0; v_code = KEY_V;
  xkb_mod_index_t shift = xkb_keymap_mod_get_index(keymap, XKB_MOD_NAME_SHIFT), l3 = xkb_keymap_mod_get_index(keymap, "Mod5");
  for (unsigned c = 1; c < 248; c++) {
    const xkb_keysym_t *s;
    if (xkb_keymap_key_get_syms_by_level(keymap, c + 8, group, 0, &s) == 1 && *s == XKB_KEY_ISO_Level3_Shift && !level3_code) level3_code = (unsigned short)c;
    if ((c >= KEY_KP7 && c <= KEY_KPDOT) || c == KEY_KPASTERISK || c == KEY_KPSLASH) continue;
    xkb_layout_index_t n = xkb_keymap_num_layouts_for_key(keymap, c + 8), g = n ? (group < n ? group : group % n) : 0;
    for (xkb_level_index_t l = 0; l < xkb_keymap_num_levels_for_key(keymap, c + 8, g) && l < 4; l++) {
      if (xkb_keymap_key_get_syms_by_level(keymap, c + 8, g, l, &s) != 1) continue;
      cp_t cp = xkb_keysym_to_utf32(*s); if (cp < 32 || cp == 127) continue;
      xkb_mod_mask_t m[8]; size_t mn = xkb_keymap_key_get_mods_for_level(keymap, c + 8, g, l, m, 8);
      for (size_t i = 0; i < mn; i++) {
        xkb_mod_mask_t sm = 1u << shift, lm = l3 == XKB_MOD_INVALID ? 0 : 1u << l3;
        if (m[i] & ~(sm | lm)) continue; // needs Caps Lock or the like
        Place p = { cp, (unsigned short)c, (m[i] & sm) != 0, (m[i] & lm) != 0 };
        int known = 0; for (int j = 0; j < place_n; j++) if (places[j].cp == cp) { known = 1; if (places[j].shift + places[j].level3 > p.shift + p.level3) places[j] = p; }
        if (!known) { places = realloc(places, sizeof(Place) * (size_t)(place_n + 1)); places[place_n++] = p; }
        break;
      }
    }
  }
  for (int i = 0; i < place_n; i++) if (places[i].cp == 'v') v_code = places[i].code;
}
static const Place *place(cp_t cp) {
  for (int i = 0; i < place_n; i++) if (places[i].cp == cp && (!places[i].level3 || level3_code)) return &places[i];
  return NULL;
}
static void set_layout(const char *layouts, const char *variants, const char *options, int g) { // with K held
  static char was[1024]; char now[1024];
  snprintf(now, sizeof now, "%s\t%s\t%s", layouts, variants, options);
  if (!*layouts) { was[0] = 0; xkb_state_unref(state); xkb_keymap_unref(keymap); state = NULL; keymap = NULL; place_n = 0; return; }
  if (!keymap || strcmp(was, now)) {
    struct xkb_rule_names names = { "evdev", "pc105", layouts, variants, options };
    struct xkb_keymap *k = xkb_keymap_new_from_names(context, &names, XKB_KEYMAP_COMPILE_NO_FLAGS);
    if (!k) return;
    struct xkb_state *s = xkb_state_new(k);
    // What is held or locked now stays so
    for (int d = 0; d < device_n; d++) for (unsigned c = 1; c < 248; c++) if (devices[d].twin >= 0 && devices[d].down[c]) xkb_state_update_key(s, c + 8, XKB_KEY_DOWN);
    int caps = 0, num = 1;
    for (int d = 0; d < device_n; d++) if (devices[d].twin >= 0) { unsigned long led[BITS(LED_CNT)] = { 0 }; if (ioctl(devices[d].fd, EVIOCGLED(sizeof led), led) >= 0) caps |= (int)HAS(led, LED_CAPSL); }
    xkb_mod_index_t cm = xkb_keymap_mod_get_index(k, XKB_MOD_NAME_CAPS), nm = xkb_keymap_mod_get_index(k, XKB_MOD_NAME_NUM);
    xkb_state_update_mask(s, xkb_state_serialize_mods(s, XKB_STATE_MODS_DEPRESSED), 0, (caps ? 1u << cm : 0) | (num ? 1u << nm : 0), 0, 0, 0);
    xkb_state_unref(state); xkb_keymap_unref(keymap); state = s; keymap = k;
    snprintf(was, sizeof was, "%s", now);
  }
  set_group((xkb_layout_index_t)(g < 0 ? 0 : g)); find_places();
}

/* ---------- Pressing keys ---------- */

static void put(int fd, int type, int code, int value) {
  struct input_event e = { 0 }; e.type = (unsigned short)type; e.code = (unsigned short)code; e.value = value;
  if (write(fd, &e, sizeof e) < 0) { /* the keyboard was unplugged */ }
}
static void sync_(int fd) { put(fd, EV_SYN, SYN_REPORT, 0); }
void sys_sleep(int ms) { usleep((useconds_t)ms * 1000); }
double sys_now(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return (double)t.tv_sec + (double)t.tv_nsec / 1e9; }

static void stroke(int code, int up) { // without K
  pthread_mutex_lock(&K);
  if (active) { put(active->twin, EV_KEY, code, !up); sync_(active->twin); }
  pthread_mutex_unlock(&K);
  usleep(1500); // some apps lose keys that come any faster
}
static void tap(int code, int ctrl, int shift, int level3) {
  if (ctrl) stroke(KEY_LEFTCTRL, 0);
  if (shift) stroke(KEY_LEFTSHIFT, 0);
  if (level3) stroke(level3_code, 0);
  stroke(code, 0); stroke(code, 1);
  if (level3) stroke(level3_code, 1);
  if (shift) stroke(KEY_LEFTSHIFT, 1);
  if (ctrl) stroke(KEY_LEFTCTRL, 1);
}
static int is_modifier(unsigned code) { return state && modifier(xkb_state_key_get_one_sym(state, code + 8)) && code != KEY_CAPSLOCK && code != KEY_NUMLOCK; }
// The person's own Shift would change what we press, so it is let go meanwhile
static void hold(int up) { // with K held
  for (int d = 0; d < device_n; d++) if (devices[d].twin >= 0) {
    int any = 0;
    for (unsigned c = 1; c < 248; c++) if (devices[d].down[c] == 1 && is_modifier(c)) { put(devices[d].twin, EV_KEY, (int)c, !up); any = 1; }
    if (any) sync_(devices[d].twin);
  }
}
void sys_begin(void) { pthread_mutex_lock(&K); hold(1); busy = 1; pthread_mutex_unlock(&K); usleep(3000); }
void sys_end(void) { pthread_mutex_lock(&K); hold(0); busy = 0; pthread_mutex_unlock(&K); }

static void type_one(cp_t cp) {
  pthread_mutex_lock(&K);
  const Place *p = place(cp); Place q = p ? *p : (Place){ 0, 0, 0, 0 };
  int caps = state && on(XKB_MOD_NAME_CAPS);
  pthread_mutex_unlock(&K);
  if (!p) return;
  if (caps && !q.level3 && ((cp >= 'a' && cp <= 'z') || (cp >= 'A' && cp <= 'Z'))) q.shift = !q.shift;
  tap(q.code, 0, q.shift, q.level3);
}
void sys_send(Kind kind, cp_t cp) {
  static const int code[] = { [K_BACK] = KEY_BACKSPACE, [K_ENTER] = KEY_ENTER, [K_TAB] = KEY_TAB, [K_ESC] = KEY_ESC, [K_UP] = KEY_UP, [K_DOWN] = KEY_DOWN };
  if (kind == K_CHAR) type_one(cp); else if (kind != K_OTHER) tap(code[kind], 0, 0, 0);
}
void sys_left(int n) { while (n-- > 0) tap(KEY_LEFT, 0, 0, 0); }
static cp_t next_cp(const char **s) {
  const unsigned char *u = (const unsigned char *)*s; cp_t c = *u; int n = c < 0x80 ? 0 : c < 0xE0 ? 1 : c < 0xF0 ? 2 : 3;
  if (n) c &= 0x3Fu >> n;
  for (int i = 1; i <= n && u[i]; i++) c = c << 6 | (u[i] & 0x3F);
  *s += n + 1; return c;
}
int sys_types(const char *s) {
  pthread_mutex_lock(&K); int ok = 1;
  while (*s && ok) ok = place(next_cp(&s)) != NULL;
  pthread_mutex_unlock(&K); return ok;
}
void sys_type(const char *s) { while (*s) type_one(next_cp(&s)); }

/* ---------- What Snipo knows ---------- */

static pthread_mutex_t A = PTHREAD_MUTEX_INITIALIZER; static pthread_cond_t answered = PTHREAD_COND_INITIALIZER;
static int asked, got; static Spot reply;

static int wait_for(int n, double seconds) { // with A held
  struct timespec t; clock_gettime(CLOCK_REALTIME, &t);
  t.tv_nsec += (long)(seconds * 1e9); t.tv_sec += t.tv_nsec / 1000000000; t.tv_nsec %= 1000000000;
  while (got != n) if (pthread_cond_timedwait(&answered, &A, &t)) return 0;
  return 1;
}
void sys_worker(void) {}
void sys_look(Spot *out) {
  pthread_mutex_lock(&A);
  int n = ++asked; eng_say("look\t%d", n);
  if (wait_for(n, .3)) *out = reply;
  pthread_mutex_unlock(&A);
}
void sys_paste(const char *s) {
  char *e = eng_escaped(s);
  pthread_mutex_lock(&A);
  int n = ++asked; eng_say("clip\t%d\t%s", n, e); wait_for(n, 1);
  pthread_mutex_unlock(&A);
  free(e);
  tap(v_code, 1, eng_terminal(), 0);
}
void sys_after_paste(void) { eng_say("unclip"); }
int from_utf8(const char *s, cp_t *out, int max);
int sys_command(const char *cmd, char *rest) {
  if (!strcmp(cmd, "layout")) {
    char *l = eng_next(&rest), *v = eng_next(&rest), *o = eng_next(&rest), *g = eng_next(&rest);
    pthread_mutex_lock(&K); set_layout(l ? l : "", v ? v : "", o ? o : "", g ? atoi(g) : 0); pthread_mutex_unlock(&K);
  } else if (!strcmp(cmd, "spot") || !strcmp(cmd, "clipped")) {
    char *f[8]; for (int i = 0; i < 8; i++) f[i] = eng_next(&rest);
    pthread_mutex_lock(&A);
    if (f[0] && atoi(f[0]) == asked) {
      memset(&reply, 0, sizeof reply); reply.n = -1;
      if (cmd[0] == 's' && f[6]) {
        reply.secure = atoi(f[1]); reply.found = atoi(f[2]); reply.x = atof(f[3]); reply.y = atof(f[4]); reply.h = atof(f[5]);
        if (atoi(f[6])) reply.n = f[7] ? from_utf8(f[7], reply.before, 80) : 0;
      }
      got = asked; pthread_cond_broadcast(&answered);
    }
    pthread_mutex_unlock(&A);
  } else return 0;
  return 1;
}

/* ---------- Keyboards coming and going ---------- */

static int copy_bits(int from, int to, int type, int count, unsigned long set) {
  unsigned long b[BITS(KEY_CNT)] = { 0 };
  if (ioctl(from, EVIOCGBIT(type, sizeof b), b) < 0) return 0;
  for (int i = 0; i < count; i++) if (HAS(b, i)) ioctl(to, set, i);
  return 1;
}
static int make_twin(int fd) {
  int u = open("/dev/uinput", O_RDWR | O_NONBLOCK | O_CLOEXEC); if (u < 0) return -1;
  unsigned long ev[BITS(EV_CNT)] = { 0 }; ioctl(fd, EVIOCGBIT(0, sizeof ev), ev);
  for (int t = 1; t < EV_CNT; t++) if (HAS(ev, t) && t != EV_REP && t != EV_FF && t != EV_PWR && t != EV_FF_STATUS) ioctl(u, UI_SET_EVBIT, t);
  copy_bits(fd, u, EV_KEY, KEY_CNT, UI_SET_KEYBIT); copy_bits(fd, u, EV_MSC, MSC_CNT, UI_SET_MSCBIT); copy_bits(fd, u, EV_LED, LED_CNT, UI_SET_LEDBIT);
  copy_bits(fd, u, EV_REL, REL_CNT, UI_SET_RELBIT); copy_bits(fd, u, EV_SW, SW_CNT, UI_SET_SWBIT);
  static const int ours[] = { KEY_LEFTCTRL, KEY_LEFTSHIFT, KEY_RIGHTALT, KEY_BACKSPACE, KEY_LEFT };
  for (unsigned i = 0; i < sizeof ours / sizeof *ours; i++) ioctl(u, UI_SET_KEYBIT, ours[i]);
  if (HAS(ev, EV_ABS)) {
    unsigned long b[BITS(ABS_CNT)] = { 0 }; ioctl(fd, EVIOCGBIT(EV_ABS, sizeof b), b);
    for (int i = 0; i < ABS_CNT; i++) if (HAS(b, i)) { struct uinput_abs_setup a = { .code = (__u16)i }; ioctl(fd, EVIOCGABS(i), &a.absinfo); ioctl(u, UI_SET_ABSBIT, i); ioctl(u, UI_ABS_SETUP, &a); }
  }
  struct uinput_setup s = { 0 }; ioctl(fd, EVIOCGID, &s.id); ioctl(fd, EVIOCGNAME(sizeof s.name - 1), s.name); if (!s.name[0]) strcpy(s.name, "Keyboard");
  ioctl(u, UI_SET_PHYS, "snipo");
  if (ioctl(u, UI_DEV_SETUP, &s) < 0 || ioctl(u, UI_DEV_CREATE) < 0) { close(u); return -1; }
  return u;
}
static void add(int node) { // with K held
  for (int d = 0; d < device_n; d++) if (devices[d].node == node) return;
  if (device_n == MAX_DEVICES) return;
  char path[40]; snprintf(path, sizeof path, "/dev/input/event%d", node);
  int fd = open(path, O_RDWR | O_NONBLOCK | O_CLOEXEC); if (fd < 0) return;
  char phys[64] = ""; ioctl(fd, EVIOCGPHYS(sizeof phys - 1), phys);
  unsigned long k[BITS(KEY_CNT)] = { 0 }; ioctl(fd, EVIOCGBIT(EV_KEY, sizeof k), k);
  int keyboard = HAS(k, KEY_A) && HAS(k, KEY_Z) && HAS(k, KEY_ENTER) && HAS(k, KEY_SPACE), pointer = HAS(k, BTN_LEFT) || HAS(k, BTN_TOUCH);
  if (!strcmp(phys, "snipo") || (!keyboard && !pointer)) { close(fd); return; }
  Device *d = &devices[device_n++]; memset(d, 0, sizeof *d); d->fd = fd; d->node = node; d->twin = -1; d->waiting = keyboard;
}
static void take(Device *d) { // with K held
  unsigned long down[BITS(KEY_CNT)] = { 0 }; ioctl(d->fd, EVIOCGKEY(sizeof down), down);
  for (unsigned i = 0; i < BITS(KEY_CNT); i++) if (down[i]) return; // or the key would stay down for everyone else
  d->twin = make_twin(d->fd); d->waiting = 0;
  if (d->twin < 0) return;
  usleep(300 * 1000); // time for the desktop to notice the twin, before the first key comes from it
  if (ioctl(d->fd, EVIOCGRAB, 1) < 0) { close(d->twin); d->twin = -1; d->waiting = 1; return; } // another program has it
  if (!active) active = d;
}
static void drop(int i) { // with K held
  Device *d = &devices[i];
  int was = active ? (int)(active - devices) : -1;
  if (d->twin >= 0) {
    if (state) for (unsigned c = 1; c < 248; c++) if (d->down[c]) xkb_state_update_key(state, c + 8, XKB_KEY_UP);
    ioctl(d->twin, UI_DEV_DESTROY); close(d->twin);
  }
  close(d->fd); memmove(d, d + 1, sizeof *d * (size_t)(--device_n - i));
  active = NULL;
  if (was >= 0 && was != i) active = &devices[was > i ? was - 1 : was];
  else for (int j = 0; j < device_n; j++) if (devices[j].twin >= 0) active = &devices[j];
}
static void scan(void) { // with K held
  DIR *dir = opendir("/dev/input"); if (!dir) return;
  for (struct dirent *e; (e = readdir(dir));) if (!strncmp(e->d_name, "event", 5)) add(atoi(e->d_name + 5));
  closedir(dir);
}

/* ---------- Keys ---------- */

static Key read_key(unsigned code) { // with K held
  Key k = { K_OTHER, 0, 0 };
  if (!state) return k;
  xkb_keysym_t s = xkb_state_key_get_one_sym(state, code + 8);
  int command = on(XKB_MOD_NAME_CTRL) || on(XKB_MOD_NAME_ALT) || on(XKB_MOD_NAME_LOGO);
  k.plain = !command && !on(XKB_MOD_NAME_SHIFT);
  switch (s) {
    case XKB_KEY_BackSpace: k.kind = K_BACK; return k;
    case XKB_KEY_Return: case XKB_KEY_KP_Enter: k.kind = K_ENTER; return k;
    case XKB_KEY_Tab: case XKB_KEY_ISO_Left_Tab: k.kind = K_TAB; return k;
    case XKB_KEY_Escape: k.kind = K_ESC; return k;
    case XKB_KEY_Up: k.kind = K_UP; return k;
    case XKB_KEY_Down: k.kind = K_DOWN; return k;
    default: break;
  }
  cp_t c = xkb_state_key_get_utf32(state, code + 8);
  if (!command && c >= 32 && c != 127) { k.kind = K_CHAR; k.cp = c; }
  return k;
}
static void key_event(Device *d, struct input_event *e) {
  unsigned c = e->code;
  pthread_mutex_lock(&K);
  if (c >= KEY_CNT) { pthread_mutex_unlock(&K); return; }
  if (c >= BTN_MISC && c < KEY_OK) { // mouse buttons on a keyboard
    put(d->twin, EV_KEY, (int)c, e->value); pthread_mutex_unlock(&K); if (e->value == 1) eng_click(); return;
  }
  active = d;
  if (e->value == 2) { // held down: how often it repeats is up to the desktop
    if (d->down[c] == 1) put(d->twin, EV_KEY, (int)c, 2);
    int other = d->down[c] == 1 && !is_modifier(c);
    pthread_mutex_unlock(&K);
    if (other) eng_moved();
    return;
  }
  int mod = c < 248 && state && modifier(xkb_state_key_get_one_sym(state, c + 8));
  if (e->value == 0) {
    int was = d->down[c]; d->down[c] = 0;
    if (c < 248 && state) xkb_state_update_key(state, c + 8, XKB_KEY_UP);
    if (was != 2 && !(busy && mod)) put(d->twin, EV_KEY, (int)c, 0);
    pthread_mutex_unlock(&K); return;
  }
  Key k = c < 248 ? read_key(c) : (Key){ K_OTHER, 0, 0 };
  d->down[c] = 1; // the modifiers of now, for whoever looks next
  if (c < 248 && state) xkb_state_update_key(state, c + 8, XKB_KEY_DOWN);
  if (mod) { if (!busy) put(d->twin, EV_KEY, (int)c, 1); pthread_mutex_unlock(&K); return; }
  int hands_off = !state;
  pthread_mutex_unlock(&K);
  int keep = !hands_off && eng_key(k);
  pthread_mutex_lock(&K);
  if (keep) d->down[c] = 2; else { put(d->twin, EV_KEY, (int)c, 1); sync_(d->twin); }
  pthread_mutex_unlock(&K);
}
static int read_device(Device *d) { // 0: gone
  struct input_event e[64]; ssize_t n = read(d->fd, e, sizeof e);
  if (n < 0) return errno == EAGAIN || errno == EINTR;
  if (n == 0) return 0;
  for (int i = 0; i < (int)(n / (ssize_t)sizeof *e); i++) {
    if (d->twin >= 0) {
      if (e[i].type == EV_KEY) key_event(d, &e[i]);
      else if (e[i].type != EV_LED && e[i].type != EV_REP) { pthread_mutex_lock(&K); put(d->twin, e[i].type, e[i].code, e[i].value); pthread_mutex_unlock(&K); }
    } else if (!d->waiting && e[i].type == EV_KEY) {
      if (e[i].code >= BTN_LEFT && e[i].code <= BTN_TASK && e[i].value == 1) eng_click();
      if (e[i].code == BTN_TOUCH) { if (e[i].value) d->touched = sys_now(); else if (sys_now() - d->touched < .25) eng_click(); } // a tap
    }
  }
  return 1;
}
static void lights(Device *d) { // Caps Lock and its friends, from the desktop to the real keyboard
  struct input_event e[16]; ssize_t n = read(d->twin, e, sizeof e);
  for (int i = 0; n > 0 && i < (int)(n / (ssize_t)sizeof *e); i++) if (e[i].type == EV_LED || e[i].type == EV_SYN) put(d->fd, e[i].type, e[i].code, e[i].value);
}
// Only Snipo may use this: what it can see is nobody else's business
static int from_snipo(void) {
  char link[64], a[1024], b[1024]; ssize_t n = readlink("/proc/self/exe", a, sizeof a - 1), m; gid_t more = getegid();
  if (setegid(getgid())) return 0; // the kernel answers about the parent only to somebody with the same rights
  snprintf(link, sizeof link, "/proc/%d/exe", (int)getppid()); m = readlink(link, b, sizeof b - 1);
  if (setegid(more)) return 0;
  if (n < 0 || m < 0) return 0;
  a[n] = b[m] = 0;
  char *r = strstr(a, "/resources/snipo-keys"); // <folder>/resources/snipo-keys, started by <folder>/snipo
  if (!r) return 0;
  strcpy(r, "/snipo"); return !strcmp(a, b);
}
int main(void) {
  if (getegid() != getgid() && !from_snipo()) return 2;
  int u = open("/dev/uinput", O_RDWR | O_CLOEXEC);
  if (u < 0) { puts("denied"); return 3; }
  close(u);
  // Nothing from the person's own folders or variables goes into a process with more rights than theirs
  context = xkb_context_new(XKB_CONTEXT_NO_DEFAULT_INCLUDES | XKB_CONTEXT_NO_ENVIRONMENT_NAMES);
  xkb_context_include_path_append(context, "/usr/share/X11/xkb");
  int watch = inotify_init1(IN_NONBLOCK | IN_CLOEXEC); inotify_add_watch(watch, "/dev/input", IN_CREATE | IN_ATTRIB);
  pthread_mutex_lock(&K); scan();
  if (!device_n) { puts("denied"); return 3; }
  for (int i = 0; i < device_n; i++) if (devices[i].waiting) take(&devices[i]);
  pthread_mutex_unlock(&K);
  eng_start(); eng_say("ready");
  for (;;) {
    struct pollfd p[MAX_DEVICES * 2 + 1]; int n = 0, count = device_n, waiting = 0;
    p[n++] = (struct pollfd){ watch, POLLIN, 0 };
    for (int i = 0; i < count; i++) { p[n++] = (struct pollfd){ devices[i].fd, POLLIN, 0 }; p[n++] = (struct pollfd){ devices[i].twin, POLLIN, 0 }; waiting |= devices[i].waiting; }
    if (poll(p, (nfds_t)n, waiting ? 200 : -1) < 0) continue;
    for (int i = count - 1; i >= 0; i--) {
      if (p[2 + i * 2].revents & POLLIN) lights(&devices[i]);
      if (p[1 + i * 2].revents && !read_device(&devices[i])) { pthread_mutex_lock(&K); drop(i); pthread_mutex_unlock(&K); }
    }
    char b[4096]; int fresh = p[0].revents && read(watch, b, sizeof b) > 0;
    pthread_mutex_lock(&K);
    if (fresh) scan(); // the rights may come a moment after the device: that is another event
    for (int i = 0; i < device_n; i++) if (devices[i].waiting) take(&devices[i]);
    pthread_mutex_unlock(&K);
  }
}
