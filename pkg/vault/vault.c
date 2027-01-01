// Windows' own protection of small secrets (DPAPI). Declared here instead of through windows.h, so that the
// build needs nothing more than before.
#include <stddef.h>

typedef struct { unsigned long size; unsigned char *data; } Blob;
__declspec(dllimport) int __stdcall CryptProtectData(Blob *in, const wchar_t *what, Blob *salt, void *reserved, void *prompt, unsigned long flags, Blob *out);
__declspec(dllimport) int __stdcall CryptUnprotectData(Blob *in, wchar_t **what, Blob *salt, void *reserved, void *prompt, unsigned long flags, Blob *out);
__declspec(dllimport) void *__stdcall LocalFree(void *memory);

// Never show a window.
#define NO_PROMPT 0x1

// Copies the answer to `to` and wipes Windows' own copy. Returns its length, or -1.
static long long hand_over(Blob made, unsigned char *to, size_t room) {
    long long length = made.size <= room ? (long long)made.size : -1;
    volatile unsigned char *from = made.data;
    for (unsigned long i = 0; i < made.size; i++) {
        if (length >= 0) to[i] = from[i];
        from[i] = 0;
    }
    LocalFree(made.data);
    return length;
}

long long charts_seal(const unsigned char *text, size_t length, unsigned char *to, size_t room) {
    Blob in = { (unsigned long)length, (unsigned char *)text }, made = { 0, 0 };
    if (length == 0 || length > 1000000 || !CryptProtectData(&in, 0, 0, 0, 0, NO_PROMPT, &made)) return -1;
    return hand_over(made, to, room);
}

long long charts_unseal(const unsigned char *sealed, size_t length, unsigned char *to, size_t room) {
    Blob in = { (unsigned long)length, (unsigned char *)sealed }, made = { 0, 0 };
    if (length == 0 || length > 1000000 || !CryptUnprotectData(&in, 0, 0, 0, 0, NO_PROMPT, &made)) return -1;
    return hand_over(made, to, room);
}
