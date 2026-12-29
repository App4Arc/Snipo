// snipo-keys: watches typing in every app and swaps shortcuts for their text.
// engine.c decides; mac.m, win.c and linux.c do the work with the system. What is typed
// stays in this process's memory: 64 characters at most, never written or sent.
#ifndef KEYS_H
#define KEYS_H
#include <stdint.h>
#include <stddef.h>

typedef uint32_t cp_t; // one Unicode character

typedef enum { K_CHAR, K_BACK, K_ENTER, K_TAB, K_ESC, K_UP, K_DOWN, K_OTHER } Kind;
typedef struct { Kind kind; cp_t cp; int plain; } Key; // plain: no Shift, Ctrl, Alt or Cmd held

// The place being typed in
typedef struct {
  int secure;             // a password field
  int found;              // the caret's place is known
  double x, y, h;         // its top left corner and height on screen
  cp_t before[80]; int n; // the text before the caret, if the app tells (n = -1 if not)
} Spot;

// engine.c
void eng_start(void);                 // starts the worker and the reader of commands
int eng_key(Key k);                   // 1: keep this key from the app
void eng_click(void);
void eng_app(const char *name);       // another app or window took the keyboard
void eng_moved(void);                 // same app, another field
void eng_say(const char *fmt, ...);   // one line to Snipo
int eng_terminal(void);               // the app in front is a terminal
char *eng_next(char **rest);          // the next field of a command
char *eng_escaped(const char *s);

// mac.m, win.c, linux.c
void sys_worker(void);                // called once in the worker thread
void sys_look(Spot *out);
void sys_send(Kind kind, cp_t cp);    // presses one key
void sys_begin(void);                 // around everything we press
void sys_end(void);
void sys_left(int n);
int sys_types(const char *utf8);      // 0: some of it isn't on the keyboard, paste it
int sys_command(const char *cmd, char *rest); // a command only this system has
void sys_type(const char *utf8);
void sys_paste(const char *utf8);
void sys_after_paste(void);           // gives the clipboard back
void sys_sleep(int ms);
double sys_now(void);                 // seconds
#endif
