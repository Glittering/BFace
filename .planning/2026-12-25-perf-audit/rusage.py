#!/usr/bin/env python3
"""Cumulative CPU time and physical footprint from proc_pid_rusage(3) on macOS."""
import ctypes, json, struct, sys

lib = ctypes.CDLL('/usr/lib/libproc.dylib')
lib.proc_pid_rusage.argtypes = [ctypes.c_int, ctypes.c_int, ctypes.c_void_p]
lib.proc_pid_rusage.restype = ctypes.c_int

class MachTimebaseInfo(ctypes.Structure):
    _fields_ = [('numer', ctypes.c_uint32), ('denom', ctypes.c_uint32)]

libSystem = ctypes.CDLL('/usr/lib/libSystem.B.dylib')
libSystem.mach_timebase_info.argtypes = [ctypes.POINTER(MachTimebaseInfo)]
libSystem.mach_timebase_info.restype = ctypes.c_int
timebase = MachTimebaseInfo()
if libSystem.mach_timebase_info(ctypes.byref(timebase)) != 0:
    raise SystemExit('mach_timebase_info failed')

pids = [int(x) for x in sys.argv[1:]]
procs = {}
for pid in pids:
    buf = (ctypes.c_ubyte * 512)()
    if lib.proc_pid_rusage(pid, 4, ctypes.byref(buf)) != 0:
        continue
    q = struct.unpack_from('<64Q', bytes(buf))
    # rusage_info_v4: ri_user_time, ri_system_time at q[2], q[3];
    # ri_resident_size q[8], ri_phys_footprint q[9].
    # ri_user_time / ri_system_time are in mach absolute-time ticks; convert
    # them with the host timebase (e.g. 24 MHz on Apple Silicon) to nanoseconds.
    user_ns = q[2] * timebase.numer // timebase.denom
    system_ns = q[3] * timebase.numer // timebase.denom
    procs[str(pid)] = {
        'user': user_ns, 'system': system_ns, 'rss': q[8], 'phys': q[9],
        'userTicks': q[2], 'systemTicks': q[3],
    }
print(json.dumps({'timebase': [timebase.numer, timebase.denom], 'procs': procs}))
