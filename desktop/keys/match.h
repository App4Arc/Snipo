// Which shortcut, if any, stands at the end of what was typed. Same rules as engine.js.
#ifndef MATCH_H
#define MATCH_H
#include "keys.h"
#define MAX_TYPED 64
#define MAX_CODE 33
#define MAX_OFFER 6
typedef struct { cp_t c[MAX_CODE]; int n; } Code;
typedef struct { Code *codes; int count; int spaced; } Codes;
int is_space(cp_t c);
int is_word(cp_t c);
int may_follow(cp_t first, int has_prev, cp_t prev);
int find_code(const Codes *all, const cp_t *typed, int n);            // index or -1
int find_offer(const Codes *all, const cp_t *typed, int n, int *out, int *part); // how many
int from_utf8(const char *s, cp_t *out, int max);
int to_utf8(cp_t c, char *out);
#endif
