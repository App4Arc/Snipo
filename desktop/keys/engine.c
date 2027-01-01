// The part that is the same on Windows, Mac and Linux. Three threads:
//   the system's key events come in through eng_key and must be answered at once,
//   the worker does everything slow (looking at the text field, pressing keys),
//   the reader takes commands from the app on standard input, one per line:
//     codes <instant|space> <shortcut>...     off <app>...     nolist <app>...     list <on|off>
//     insert <n> <back> <text>    answers "fire <n>"; back: steps left afterwards
//     cancel <n>   pick <row>   close
// and tells it, on standard output:
//     app <name>   offer <x> <y> <height> <known> <chosen row> <shortcut>...   none   away
//     fire <n> <shortcut>
// Fields are separated by tabs; \n, \t and \\ are written with a backslash.
#include "match.h"
#include <pthread.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static pthread_mutex_t M = PTHREAD_MUTEX_INITIALIZER, OUT = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t wake = PTHREAD_COND_INITIALIZER;

static Codes codes;
static char **off, **nolist; static int off_n, nolist_n;
static char app[256]; static int app_off, app_nolist, list_off;

static cp_t typed[MAX_TYPED]; static int typed_n;
static int quiet;                 // the list was closed with Esc, until the next word

static struct { int want, open, n, idx[MAX_OFFER], part, at; Spot spot; int placed; } list;

#define MAX_HELD 256
static struct {
  int on, serial, index, erase, looked, ready;  // looked: the field was already checked
  cp_t typed[MAX_TYPED]; int typed_n;           // what stood there, the last key included
  int first;                                    // held[0] is the key that finished the shortcut
  Key held[MAX_HELD]; int held_n;
  char *text; int back;
  double since; int sent, dropped;
} swap;

void eng_say(const char *fmt, ...) {
  va_list a; va_start(a, fmt);
  pthread_mutex_lock(&OUT);
  vprintf(fmt, a); putchar('\n'); fflush(stdout);
  pthread_mutex_unlock(&OUT);
  va_end(a);
}
char *eng_escaped(const char *s) {
  char *o = malloc(strlen(s) * 2 + 1), *p = o;
  for (; *s; s++) {
    if (*s == '\n') { *p++ = '\\'; *p++ = 'n'; } else if (*s == '\t') { *p++ = '\\'; *p++ = 't'; }
    else if (*s == '\\') { *p++ = '\\'; *p++ = '\\'; } else if (*s != '\r') *p++ = *s;
  }
  *p = 0; return o;
}
static void unescape(char *s) {
  char *o = s;
  for (; *s; s++) {
    if (*s == '\\' && s[1]) { s++; *o++ = *s == 'n' ? '\n' : *s == 't' ? '\t' : *s; } else *o++ = *s;
  }
  *o = 0;
}

/* ---------- With M held ---------- */

static void close_list(void) {
  if (list.open) eng_say("none");
  list.open = list.want = list.n = list.placed = 0;
}
static void clear(void) { typed_n = 0; quiet = 0; close_list(); }
static void push(cp_t c) {
  if (typed_n == MAX_TYPED) { memmove(typed, typed + 1, sizeof(cp_t) * (MAX_TYPED - 1)); typed_n--; }
  typed[typed_n++] = c;
}
static void code_text(int index, char *out) { // a backslash in a shortcut is written twice
  const Code *c = &codes.codes[index]; char *p = out;
  for (int i = 0; i < c->n && p - out < MAX_CODE * 4 - 5; i++) { if (c->c[i] == '\\') *p++ = '\\'; p += to_utf8(c->c[i], p); }
  *p = 0;
}
static void show_list(void) {
  char row[MAX_OFFER * (MAX_CODE * 4 + 2)], one[MAX_CODE * 4 + 1]; row[0] = 0;
  for (int i = 0; i < list.n; i++) { code_text(list.idx[i], one); strcat(row, "\t"); strcat(row, one); }
  list.open = 1;
  eng_say("offer\t%.1f\t%.1f\t%.1f\t%d\t%d%s", list.spot.x, list.spot.y, list.spot.h, list.spot.found, list.at, row);
}
static void offer(void) {
  int idx[MAX_OFFER], part, n = 0;
  if (!quiet && !app_off && !app_nolist && !list_off && typed_n) n = find_offer(&codes, typed, typed_n, idx, &part);
  if (!n) { close_list(); return; }
  // A lone "/" may just be a slash, so Enter keeps its normal meaning there
  int keep = list.open && list.at >= 0 ? list.idx[list.at] : -1, at = part > 1 ? 0 : -1;
  for (int i = 0; i < n; i++) if (idx[i] == keep) at = i;
  int same = list.placed && list.spot.found && part != 1; // an app that didn't tell the place may do so now
  memcpy(list.idx, idx, sizeof idx); list.n = n; list.part = part; list.at = at; list.want = 1;
  if (same) show_list(); else { list.placed = 0; pthread_cond_signal(&wake); }
}
// Starts swapping codes[index] for its text. `erase` characters are on screen already.
static void begin(int index, int erase, int looked, const Key *last) {
  swap.on = 1; swap.serial++; swap.index = index; swap.erase = erase; swap.looked = looked;
  swap.ready = swap.sent = swap.dropped = 0; swap.held_n = 0; swap.first = last != NULL;
  if (last) swap.held[swap.held_n++] = *last;
  memcpy(swap.typed, typed, sizeof typed); swap.typed_n = typed_n;
  swap.since = sys_now();
  free(swap.text); swap.text = NULL;
  clear();
  pthread_cond_signal(&wake);
}
static int listed(char **names, int n, const char *name) {
  for (int i = 0; i < n; i++) if (!strcmp(names[i], name)) return 1;
  return 0;
}
int eng_terminal(void) { return app_nolist; }
static void judge_app(void) { app_off = listed(off, off_n, app); app_nolist = listed(nolist, nolist_n, app); }

/* ---------- From the system ---------- */

static int key(Key k) {
  if (swap.on) { // keep the order: these come after the text
    if (k.kind == K_OTHER || (!k.plain && k.kind != K_CHAR)) return 0;
    if (swap.held_n < MAX_HELD) swap.held[swap.held_n++] = k;
    return 1;
  }
  if (app_off) return 0;
  if (list.open && k.plain) {
    if (k.kind == K_DOWN || k.kind == K_UP) {
      list.at = (list.at + (k.kind == K_DOWN ? 1 : list.at < 0 ? 0 : -1) + list.n) % list.n;
      show_list(); return 1;
    }
    if ((k.kind == K_ENTER || k.kind == K_TAB) && list.at >= 0) { begin(list.idx[list.at], list.part, 1, NULL); return 1; }
    if (k.kind == K_ESC) { close_list(); quiet = 1; return 1; }
  }
  if (k.kind == K_CHAR) {
    push(k.cp);
    if (is_space(k.cp)) quiet = 0;
    int hit = find_code(&codes, typed, typed_n);
    // The last key never reaches the app, so there is one less to erase
    if (hit >= 0) { begin(hit, codes.codes[hit].n - (codes.spaced ? 0 : 1), 0, &k); return 1; }
    offer();
  } else if (k.kind == K_BACK && k.plain) { if (typed_n) typed_n--; offer(); }
  else clear();
  return 0;
}
int eng_key(Key k) {
  pthread_mutex_lock(&M); int r = key(k); pthread_mutex_unlock(&M); return r;
}
void eng_click(void) {
  pthread_mutex_lock(&M);
  if (list.open) eng_say("away"); // perhaps a click on the list itself; the app knows
  else if (!swap.on) clear();
  pthread_mutex_unlock(&M);
}
void eng_moved(void) { pthread_mutex_lock(&M); if (!swap.on) clear(); pthread_mutex_unlock(&M); }
static void in_front(const char *name) {
  if (!swap.on) clear();
  if (strcmp(app, name)) {
    snprintf(app, sizeof app, "%s", name); judge_app();
    char *e = eng_escaped(app); eng_say("app\t%s", e); free(e);
  }
}
void eng_app(const char *name) { pthread_mutex_lock(&M); in_front(name); pthread_mutex_unlock(&M); }

/* ---------- The worker ---------- */

// Editors put marks nobody sees around the text, and a picture or a mention is one odd character
static void tidy(Spot *s) {
  int n = 0;
  for (int i = 0; i < s->n; i++) {
    cp_t c = s->before[i];
    if (c == 0x200B || c == 0x200E || c == 0x200F || c == 0x2060 || c == 0xFEFF || c == 0xAD) continue;
    s->before[n++] = c == 0xFFFC || c < 32 ? ' ' : c;
  }
  if (s->n > 0) s->n = n;
}
// Does the app's own text agree that a shortcut may stand here?
static int fits(const Spot *s, const cp_t *was, int was_n, int erase, cp_t first) {
  if (s->secure) return 0;
  if (s->n < erase) return 1; // it doesn't say
  for (int i = 0; i < erase; i++) if (s->before[s->n - erase + i] != was[was_n - erase + i]) return 1; // not caught up yet
  return may_follow(first, s->n > erase, s->n > erase ? s->before[s->n - erase - 1] : 0);
}
static void replay(int from) { // with M held
  // Keys can still arrive while the first ones are sent
  for (int i = from; i < swap.held_n; i++) {
    Key k = swap.held[i];
    pthread_mutex_unlock(&M); sys_send(k.kind, k.cp); pthread_mutex_lock(&M);
    if (k.kind == K_CHAR) push(k.cp); else if (k.kind == K_BACK) { if (typed_n) typed_n--; } else typed_n = 0;
  }
  swap.held_n = 0; swap.on = 0;
}
static void give_up(void) { // with M held: put back what was kept from the app
  if (swap.first && swap.typed_n) { memcpy(typed, swap.typed, sizeof typed); typed_n = swap.typed_n - 1; } // replay adds the last one
  pthread_mutex_unlock(&M); sys_begin(); pthread_mutex_lock(&M);
  replay(0);
  pthread_mutex_unlock(&M); sys_end(); pthread_mutex_lock(&M);
}
// When a text was pasted and the person's own clipboard is still to be given back.
// The app reads it in its own time, a busy browser after half a second. Only the worker uses this.
static double pasted;
static void give_back(double after) { // without M
  if (!pasted) return;
  while (sys_now() - pasted < after) sys_sleep(10);
  sys_after_paste(); pasted = 0;
}
static void insert(void) { // with M held
  char *text = swap.text; int back = swap.back, erase = swap.erase;
  swap.text = NULL;
  pthread_mutex_unlock(&M);
  // Line breaks typed as Enter would send a chat message, so those are pasted
  int paste = strlen(text) > 200 || strchr(text, '\n') || strchr(text, '\t') || !sys_types(text);
  if (paste) give_back(.4);
  sys_begin();
  for (int i = 0; i < erase; i++) sys_send(K_BACK, 0);
  if (paste) { sys_paste(text); if (back) sys_sleep(80); } else sys_type(text);
  if (back) sys_left(back);
  pthread_mutex_lock(&M);
  typed_n = 0;
  replay(swap.first);
  pthread_mutex_unlock(&M);
  sys_end();
  if (paste) pasted = sys_now();
  free(text);
  pthread_mutex_lock(&M);
}
static void *worker(void *unused) {
  (void)unused;
  sys_worker();
  pthread_mutex_lock(&M);
  for (;;) {
    if (swap.on && !swap.sent) {
      int n = swap.serial, erase = swap.erase, was_n = swap.typed_n - swap.first, ok = 1;
      if (!swap.looked) {
        cp_t was[MAX_TYPED], first = codes.codes[swap.index].c[0]; memcpy(was, swap.typed, sizeof was);
        Spot s; memset(&s, 0, sizeof s); s.n = -1;
        pthread_mutex_unlock(&M); sys_look(&s); tidy(&s); pthread_mutex_lock(&M);
        ok = fits(&s, was, was_n, erase, first);
      }
      if (ok) { char one[MAX_CODE * 4 + 1]; code_text(swap.index, one); swap.sent = 1; eng_say("fire\t%d\t%s", n, one); } else give_up();
    } else if (swap.on && swap.ready) insert();
    else if (swap.on && (swap.dropped || sys_now() - swap.since > 2)) give_up();
    else if (!swap.on && list.want && !list.placed) {
      Spot s; memset(&s, 0, sizeof s); s.n = -1;
      cp_t was[MAX_TYPED]; int was_n = typed_n, part = list.part; memcpy(was, typed, sizeof was);
      // The key goes to the app only after this thread was woken; let it get there
      pthread_mutex_unlock(&M); sys_sleep(25); sys_look(&s); tidy(&s); pthread_mutex_lock(&M);
      if (!list.want || list.placed) continue;
      if (!fits(&s, was, was_n, part, '/')) { quiet = 1; close_list(); }
      else { list.spot = s; list.placed = 1; show_list(); }
    } else if (swap.on) { // the app is fetching the text
      pthread_mutex_unlock(&M); sys_sleep(2); pthread_mutex_lock(&M);
    } else if (pasted) { // meanwhile shortcuts and the list go on
      pthread_mutex_unlock(&M); if (sys_now() - pasted < 1.2) sys_sleep(10); else give_back(0); pthread_mutex_lock(&M);
    } else pthread_cond_wait(&wake, &M);
  }
  return NULL;
}

/* ---------- Commands ---------- */

char *eng_next(char **rest) {
  char *s = *rest;
  if (!s) return NULL;
  char *t = strchr(s, '\t');
  if (t) { *t = 0; *rest = t + 1; } else *rest = NULL;
  unescape(s);
  return s;
}
static void names(char ***to, int *n, char *rest) {
  for (int i = 0; i < *n; i++) free((*to)[i]);
  free(*to); *to = NULL; *n = 0;
  for (char *s; (s = eng_next(&rest));) {
    *to = realloc(*to, sizeof(char *) * (size_t)(*n + 1));
    (*to)[(*n)++] = strdup(s);
  }
  judge_app();
  if (app_off || app_nolist) close_list();
}
static void command(char *line) {
  char *rest = line, *cmd = eng_next(&rest);
  if (!strcmp(cmd, "codes")) {
    char *mode = eng_next(&rest);
    Codes now = { 0 }; now.spaced = mode && !strcmp(mode, "space");
    for (char *s; (s = eng_next(&rest));) {
      now.codes = realloc(now.codes, sizeof(Code) * (size_t)(now.count + 1));
      Code *c = &now.codes[now.count++]; memset(c, 0, sizeof *c);
      c->n = from_utf8(s, c->c, MAX_CODE);
    }
    // Snipo says this after every sync. Mostly nothing is new, and the person may be in the middle of a shortcut
    if (now.spaced == codes.spaced && now.count == codes.count && (!now.count || !memcmp(now.codes, codes.codes, sizeof(Code) * (size_t)now.count))) { free(now.codes); return; }
    if (swap.on && !swap.sent) swap.dropped = swap.sent = 1; // its index may mean something else now
    close_list(); free(codes.codes); codes = now;
    if (!swap.on) offer();
  } else if (!strcmp(cmd, "off")) names(&off, &off_n, rest);
  else if (!strcmp(cmd, "nolist")) names(&nolist, &nolist_n, rest);
  else if (!strcmp(cmd, "list")) { char *on = eng_next(&rest); list_off = on && !strcmp(on, "off"); if (list_off) close_list(); }
  else if (!strcmp(cmd, "front")) { char *name = eng_next(&rest); in_front(name ? name : ""); } // Linux: snipo-look knows it
  else if (!strcmp(cmd, "close")) { if (!swap.on) clear(); }
  else if (!strcmp(cmd, "pick")) {
    char *i = eng_next(&rest); int row = i ? atoi(i) : -1;
    if (list.open && !swap.on && row >= 0 && row < list.n) begin(list.idx[row], list.part, 1, NULL);
  } else if (!strcmp(cmd, "insert") || !strcmp(cmd, "cancel")) {
    char *n = eng_next(&rest);
    if (!swap.on || !n || atoi(n) != swap.serial || swap.ready) return;
    char *back = eng_next(&rest), *text = eng_next(&rest);
    if (cmd[0] == 'c' || !text) swap.dropped = 1;
    else { swap.back = atoi(back); swap.text = strdup(text); swap.ready = 1; }
  } else sys_command(cmd, rest);
  pthread_cond_signal(&wake);
}
static void *reader(void *unused) {
  (void)unused;
  size_t cap = 4096, n = 0; char *line = malloc(cap);
  for (int c; (c = getchar()) != EOF;) {
    if (c == '\r') continue;
    if (c == '\n') { line[n] = 0; pthread_mutex_lock(&M); command(line); pthread_mutex_unlock(&M); n = 0; continue; }
    if (n + 2 > cap) line = realloc(line, cap *= 2);
    line[n++] = (char)c;
  }
  _Exit(0); // Snipo itself is gone
}
void eng_start(void) {
  pthread_t a, b;
  pthread_create(&a, NULL, worker, NULL);
  pthread_create(&b, NULL, reader, NULL);
}
