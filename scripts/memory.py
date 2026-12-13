"""Sum sampled working sets of just the Chrome test process tree supplied by CDP."""

import sys
from ctypes import Structure, byref, c_size_t, c_ulong, c_void_p, sizeof, windll


class Counters(Structure):
    _fields_ = [
        ("cb", c_ulong),
        ("faults", c_ulong),
        ("peak", c_size_t),
        ("rss", c_size_t),
        ("other", c_size_t * 6),
    ]


k = windll.kernel32
k.OpenProcess.restype = c_void_p
total = 0
for pid in sys.argv[1:]:
    handle = k.OpenProcess(0x0410, False, int(pid))
    if handle:
        info = Counters()
        if windll.psapi.GetProcessMemoryInfo(c_void_p(handle), byref(info), sizeof(info)):
            total += info.rss
        k.CloseHandle(c_void_p(handle))
print(round(total / 1048576))
