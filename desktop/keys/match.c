#include "match.h"
#include <string.h>

int is_space(cp_t c) {
  return c == ' ' || (c >= 9 && c <= 13) || c == 0xA0 || c == 0xFEFF || c == 0xFFFC || (c >= 0x2000 && c <= 0x200B) || c == 0x3000;
}
int is_word(cp_t c) {
  if (c < 128) return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
  return c >= 0xC0 && c != 0xD7 && c != 0xF7 && !(c >= 0x2000 && c <= 0x2BFF) && !(c >= 0x3000 && c <= 0x303F);
}
static int opens(cp_t c) {
  return c == '(' || c == '[' || c == '{' || c == '"' || c == '\'' || c == 0xAB || c == 0x2018 || c == 0x201C || c == 0x2039 || c == 0x201E;
}
// "/home" needs a space or a bracket before it, so web addresses and "and/or"
// stay as typed. "sig" mustn't fire inside "design". ";sig" may follow anything.
int may_follow(cp_t first, int has_prev, cp_t prev) {
  if (!has_prev) return 1;
  if (first == '/') return is_space(prev) || opens(prev);
  return !(is_word(first) && is_word(prev));
}
static int ends(const cp_t *typed, int n, const cp_t *part, int k) {
  return k <= n && !memcmp(typed + n - k, part, (size_t)k * sizeof(cp_t));
}
int find_code(const Codes *all, const cp_t *typed, int n) {
  int best = -1;
  if (all->spaced) { if (!n || typed[n - 1] != ' ') return -1; n--; }
  for (int i = 0; i < all->count; i++) {
    const Code *s = &all->codes[i];
    if (!s->n || !ends(typed, n, s->c, s->n) || (best >= 0 && all->codes[best].n >= s->n)) continue;
    if (!may_follow(s->c[0], n > s->n, n > s->n ? typed[n - s->n - 1] : 0)) continue;
    best = i;
  }
  return best;
}
// The unfinished shortcut at the end, and the ones it could become.
int find_offer(const Codes *all, const cp_t *typed, int n, int *out, int *part) {
  int found = 0; *part = 0;
  for (int i = 0; i < all->count; i++) {
    const Code *s = &all->codes[i];
    if (!s->n || is_word(s->c[0])) continue;
    int k = all->spaced ? s->n : s->n - 1;
    if (k > n) k = n;
    for (; k > 0; k--) {
      if (!ends(typed, n, s->c, k)) continue;
      if (n > k && !may_follow('/', 1, typed[n - k - 1])) continue;
      if (k > *part) { *part = k; found = 0; }
      if (k == *part && found < MAX_OFFER) out[found++] = i;
      break;
    }
  }
  return found;
}
int from_utf8(const char *s, cp_t *out, int max) {
  const unsigned char *p = (const unsigned char *)s; int n = 0;
  while (*p && n < max) {
    int more = *p < 0x80 ? 0 : *p >= 0xF0 ? 3 : *p >= 0xE0 ? 2 : 1;
    cp_t c = more == 0 ? *p : more == 3 ? *p & 7 : more == 2 ? *p & 15 : *p & 31;
    p++;
    while (more-- && (*p & 0xC0) == 0x80) c = c << 6 | (*p++ & 0x3F);
    out[n++] = c;
  }
  return n;
}
int to_utf8(cp_t c, char *o) {
  int n = 0;
  if (c < 0x80) o[n++] = (char)c;
  else if (c < 0x800) { o[n++] = (char)(0xC0 | c >> 6); o[n++] = (char)(0x80 | (c & 63)); }
  else if (c < 0x10000) { o[n++] = (char)(0xE0 | c >> 12); o[n++] = (char)(0x80 | (c >> 6 & 63)); o[n++] = (char)(0x80 | (c & 63)); }
  else { o[n++] = (char)(0xF0 | c >> 18); o[n++] = (char)(0x80 | (c >> 12 & 63)); o[n++] = (char)(0x80 | (c >> 6 & 63)); o[n++] = (char)(0x80 | (c & 63)); }
  o[n] = 0;
  return n;
}
