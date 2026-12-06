#!/usr/bin/env python3
"""Read-only worker sensor (Worker Health 001B). Prints one heartbeat-note line `host: {json}` for the
existing lane beat route. Measures only the volumes named on argv (checkout / artifact / temp), the effective
cgroup memory headroom, and a host-taken UTC timestamp. Writes nothing, deletes nothing, calls no network.
Unknown stays absent: a missing field is never a zero. Per-volume values are reported as the minimum across
volumes (conservative) and the volume ids are deduplicated by st_dev so a shared filesystem counts once."""
import datetime, json, os, sys

def volume(path):
    try:
        s = os.statvfs(path); dev = os.stat(path).st_dev
    except OSError:
        return None
    return dev, s.f_bavail * s.f_frsize, s.f_blocks * s.f_frsize, s.f_favail

def _read(p):
    try:
        with open(p) as f: return f.read().strip()
    except OSError:
        return None

def cgroup_avail(root='/sys/fs/cgroup', own='/proc/self/cgroup'):
    """Headroom under the tightest memory.max on this process's cgroup path (v2). None when no cap or unreadable."""
    line = (_read(own) or '').splitlines()
    rel = next((l.split('::', 1)[1] for l in line if l.startswith('0::')), None)
    if rel is None: return None
    best = None
    parts = [p for p in rel.split('/') if p]
    for n in range(len(parts), -1, -1):
        d = os.path.join(root, *parts[:n])
        mx, cur = _read(os.path.join(d, 'memory.max')), _read(os.path.join(d, 'memory.current'))
        if mx and mx != 'max' and cur and mx.isdigit() and cur.isdigit():
            a = max(0, int(mx) - int(cur)); best = a if best is None else min(best, a)
    return best

def meminfo_avail(p='/proc/meminfo'):
    t = _read(p) or ''
    for l in t.splitlines():
        if l.startswith('MemAvailable:'):
            try: return int(l.split()[1]) * 1024
            except (ValueError, IndexError): return None
    return None

def probe(paths, scope, now=None, root='/sys/fs/cgroup', own='/proc/self/cgroup', mi='/proc/meminfo'):
    vols = [volume(p) for p in paths]
    r = {'measuredAt': (now or datetime.datetime.now(datetime.timezone.utc)).isoformat(), 'scope': scope}
    if vols and all(v is not None for v in vols):
        uniq = {v[0]: v for v in vols}.values()
        r['diskFreeBytes'] = min(v[1] for v in uniq); r['diskTotalBytes'] = min(v[2] for v in uniq); r['inodesFree'] = min(v[3] for v in uniq)
    m = meminfo_avail(mi)
    if m is not None: r['memFreeBytes'] = m
    c = cgroup_avail(root, own)
    if c is not None: r['cgroupMemAvailBytes'] = c
    return r

if __name__ == '__main__':
    scope = os.environ.get('SENSOR_SCOPE', 'checkout+artifact+tmp')
    print('host: ' + json.dumps(probe(sys.argv[1:], scope), separators=(',', ':')))
