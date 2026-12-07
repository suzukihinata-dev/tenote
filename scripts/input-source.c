/*
 * macOS の入力ソースを一覧・選択する小さな補助ツール。
 * R1-030 の実機確認で日本語入力に切り替え、終わったら元に戻すために使う。
 * 実行時に clang でビルドする (scripts/verify-japanese-input.mjs)。
 *
 * select は、親の入力メソッドが無効な場合はそれを有効にしてから選ぶ。
 * 有効にした入力ソースがあるときは `enabled\t<ID>` の行を出力する。呼び出し側は終了後に disable で戻す。
 *
 * 使い方: input-source list [--all] | current | select <id> | enable <id> | disable <id>
 */
#include <Carbon/Carbon.h>
#include <CoreFoundation/CoreFoundation.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static char *text(CFTypeRef value) {
  if (!value) return strdup("-");
  char buffer[1024];
  if (!CFStringGetCString((CFStringRef)value, buffer, sizeof buffer, kCFStringEncodingUTF8)) return strdup("?");
  return strdup(buffer);
}

static void print_source(TISInputSourceRef source) {
  char *kind = text(TISGetInputSourceProperty(source, kTISPropertyInputSourceType));
  char *id = text(TISGetInputSourceProperty(source, kTISPropertyInputSourceID));
  char *mode = text(TISGetInputSourceProperty(source, kTISPropertyInputModeID));
  char *name = text(TISGetInputSourceProperty(source, kTISPropertyLocalizedName));
  CFTypeRef enabled = TISGetInputSourceProperty(source, kTISPropertyInputSourceIsEnabled);
  CFTypeRef selected = TISGetInputSourceProperty(source, kTISPropertyInputSourceIsSelected);
  printf("%s\t%s\t%s\t%s\t%s\t%s\n", kind, id, mode, name,
         enabled && CFBooleanGetValue((CFBooleanRef)enabled) ? "enabled" : "disabled",
         selected && CFBooleanGetValue((CFBooleanRef)selected) ? "selected" : "-");
  free(kind); free(id); free(mode); free(name);
}

/* 入力ソースの ID または入力モードの ID で探す。 */
static TISInputSourceRef find(CFArrayRef list, const char *wanted) {
  for (CFIndex i = 0; i < CFArrayGetCount(list); i++) {
    TISInputSourceRef source = (TISInputSourceRef)CFArrayGetValueAtIndex(list, i);
    char *id = text(TISGetInputSourceProperty(source, kTISPropertyInputSourceID));
    char *mode = text(TISGetInputSourceProperty(source, kTISPropertyInputModeID));
    int found = !strcmp(id, wanted) || !strcmp(mode, wanted);
    free(id); free(mode);
    if (found) return source;
  }
  return NULL;
}

/* 入力モードの親 (例: ローマ字入力) を ID の前方一致で探す。 */
static TISInputSourceRef find_parent(CFArrayRef list, TISInputSourceRef mode) {
  char *id = text(TISGetInputSourceProperty(mode, kTISPropertyInputSourceID));
  char *dot = strrchr(id, '.');
  if (!dot) { free(id); return NULL; }
  *dot = 0;
  TISInputSourceRef parent = find(list, id);
  free(id);
  return parent;
}

static void report_enabled(TISInputSourceRef source) {
  char *id = text(TISGetInputSourceProperty(source, kTISPropertyInputSourceID));
  printf("enabled\t%s\n", id);
  free(id);
}

int main(int argc, char **argv) {
  if (argc >= 2 && !strcmp(argv[1], "list")) {
    CFArrayRef list = TISCreateInputSourceList(NULL, argc >= 3 && !strcmp(argv[2], "--all"));
    for (CFIndex i = 0; i < CFArrayGetCount(list); i++) print_source((TISInputSourceRef)CFArrayGetValueAtIndex(list, i));
    return 0;
  }
  if (argc >= 2 && !strcmp(argv[1], "current")) {
    TISInputSourceRef source = TISCopyCurrentKeyboardInputSource();
    char *id = text(TISGetInputSourceProperty(source, kTISPropertyInputSourceID));
    char *mode = text(TISGetInputSourceProperty(source, kTISPropertyInputModeID));
    printf("%s\t%s\n", id, mode);
    return 0;
  }
  if (argc >= 3 && (!strcmp(argv[1], "select") || !strcmp(argv[1], "enable") || !strcmp(argv[1], "disable"))) {
    CFArrayRef list = TISCreateInputSourceList(NULL, true);
    TISInputSourceRef source = find(list, argv[2]);
    if (!source) { fprintf(stderr, "input source not found: %s\n", argv[2]); return 2; }
    OSStatus status = noErr;
    if (!strcmp(argv[1], "select")) {
      CFTypeRef enabled = TISGetInputSourceProperty(source, kTISPropertyInputSourceIsEnabled);
      if (!enabled || !CFBooleanGetValue((CFBooleanRef)enabled)) {
        status = TISEnableInputSource(source);
        if (status != noErr) { fprintf(stderr, "enable failed: %d\n", (int)status); return 3; }
        report_enabled(source);
      }
      status = TISSelectInputSource(source);
      if (status != noErr) {
        TISInputSourceRef parent = find_parent(list, source);
        if (parent && TISEnableInputSource(parent) == noErr) {
          report_enabled(parent);
          status = TISSelectInputSource(source);
        }
      }
    } else if (!strcmp(argv[1], "enable")) status = TISEnableInputSource(source);
    else status = TISDisableInputSource(source);
    if (status != noErr) { fprintf(stderr, "%s failed: %d\n", argv[1], (int)status); return 3; }
    return 0;
  }
  fprintf(stderr, "usage: input-source list [--all] | current | select <id> | enable <id> | disable <id>\n");
  return 1;
}
