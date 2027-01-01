// cc -I../keys match.c ../keys/match.c && ./a.out
#include "match.h"
#include <stdio.h>
#include <string.h>
static Codes all; static Code list[8]; static int bad;
static void codes(int spaced, const char **s) { all.codes = list; all.spaced = spaced; for (all.count = 0; s[all.count]; all.count++) list[all.count].n = from_utf8(s[all.count], list[all.count].c, MAX_CODE); }
static void hit(const char *t, const char *want) { cp_t b[64]; int i = find_code(&all, b, from_utf8(t, b, 64)); char got[200] = "-", *p = got; if (i >= 0) for (int j = 0; j < list[i].n; j++) p += to_utf8(list[i].c[j], p); int ok = !strcmp(got, want); bad += !ok; printf("%s '%s' -> %s\n", ok ? "ok  " : "FAIL", t, got); }
static void offer(const char *t, int want, int wpart) { cp_t b[64]; int idx[6], part, n = find_offer(&all, b, from_utf8(t, b, 64), idx, &part); int ok = n == want && part == wpart; bad += !ok; printf("%s offer '%s' -> %d (%d)\n", ok ? "ok  " : "FAIL", t, n, part); }
int main(void) {
  codes(0, (const char *[]){ "/home", "/homework", ";sig", "sig", "/ঠিক", NULL });
  hit("/home", "/home"); hit("go /home", "/home"); hit("https://home", "-"); hit("x.com/home", "-"); hit("(/home", "/home"); hit("\n/home", "/home"); hit("a;sig", ";sig"); hit("design sig", "sig"); hit("desig", "-"); hit("é/ঠিক", "-"); hit(" /ঠিক", "/ঠিক");
  offer("/", 3, 1); offer("/h", 2, 2); offer("and/h", 0, 0); offer("x ;s", 1, 2); offer("/home", 1, 5); offer("s", 0, 0); offer("a //", 0, 0); offer("\xE2\x80\x8B/h", 2, 2);
  codes(1, (const char *[]){ "/home", "omw", NULL });
  hit("omw", "-"); hit("omw ", "omw"); hit("tomw ", "-"); hit("a /home ", "/home"); offer("/home", 1, 5);
  return bad;
}
