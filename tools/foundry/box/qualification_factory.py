"""Qualify a registered suite at an exact Git commit. Not a security sandbox."""
import argparse, hashlib, json, os, platform, re, resource, signal, subprocess, sys, tempfile, time
from pathlib import Path
ROOT = Path(__file__).resolve().parents[3]
BOX = 'tools/foundry/box'
LIMIT = 4 * 1024 * 1024

def git(*args):
    return subprocess.check_output(['git', '-C', str(ROOT), *args])

def limits():
    os.setsid()
    for kind, value in ((resource.RLIMIT_FSIZE, LIMIT), (resource.RLIMIT_CORE, 0), (resource.RLIMIT_CPU, 120), (resource.RLIMIT_NOFILE, 256)):
        resource.setrlimit(kind, (value, value))

def run(revision, suite):
    if not re.fullmatch(r'[0-9a-f]{40}', revision) or git('rev-parse', '--verify', revision+'^{commit}').decode().strip() != revision:
        raise ValueError('full exact commit required')
    runner = git('show', f'{revision}:{BOX}/qualification_factory.py')
    if Path(__file__).read_bytes() != runner:
        raise ValueError('executing factory differs from selected revision')
    raw = git('show', f'{revision}:{BOX}/qualification_suites.json')
    manifest = json.loads(raw)
    if set(manifest) != {'version', 'suites'} or manifest['version'] != 1:
        raise ValueError('invalid manifest')
    entry = manifest['suites'][suite]
    modules, timeout, expected_count = entry['modules'], entry['timeout_seconds'], entry['expected_count']
    if set(entry) != {'modules', 'timeout_seconds', 'expected_count'} or type(expected_count) is not int or expected_count < 1 or not isinstance(modules, list) or not modules or any(not isinstance(m, str) or not re.fullmatch(r'test_[a-z0-9_]+', m) for m in modules) or len(set(modules)) != len(modules) or type(timeout) is not int or not 1 <= timeout <= 120:
        raise ValueError('invalid suite')
    tree = git('ls-tree', '-rz', revision, '--', BOX)
    expected = []
    for line in tree.split(b'\0'):
        if not line:
            continue
        meta, path = line.split(b'\t', 1)
        mode, kind, oid = meta.decode('ascii').split()
        name = path.decode('utf-8')
        if mode not in ('100644', '100755') or kind != 'blob' or not re.fullmatch(r'tools/foundry/box/[a-zA-Z0-9_./-]+', name) or any(p in ('', '.', '..') for p in name.split('/')):
            raise ValueError('unsafe or non-regular source')
        expected.append((name, oid))
    if not expected:
        raise ValueError('empty source tree')
    with tempfile.TemporaryDirectory(prefix='foundry-qualify-') as tmp:
        archive = subprocess.Popen(['git', '-C', str(ROOT), 'archive', revision, BOX], stdout=subprocess.PIPE)
        extract = subprocess.run(['tar', '-x', '-C', tmp], stdin=archive.stdout, capture_output=True)
        archive.stdout.close()
        if archive.wait() or extract.returncode:
            raise RuntimeError('archive failed')
        sources = {}
        for name, oid in expected:
            data = (Path(tmp)/name).read_bytes()
            if hashlib.sha1(b'blob '+str(len(data)).encode()+b'\0'+data).hexdigest() != oid:
                raise ValueError('source mismatch')
            sources[name] = {'git_blob':oid, 'sha256':hashlib.sha256(data).hexdigest()}
        cmd = [sys.executable, '-B', '-m', 'unittest', '-v', *modules]
        started, begin = time.time(), time.monotonic(); timed_out = False
        with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
            proc = subprocess.Popen(cmd, cwd=Path(tmp)/BOX, stdout=out, stderr=err, preexec_fn=limits, env={'PATH':os.environ.get('PATH',''), 'LANG':'C.UTF-8', 'PYTHONNOUSERSITE':'1'})
            try:
                proc.wait(timeout=timeout)
            except subprocess.TimeoutExpired:
                timed_out = True
                os.killpg(proc.pid, signal.SIGKILL); proc.wait()
            elapsed = time.monotonic()-begin
            out.seek(0); err.seek(0)
            stdout, stderr = out.read(LIMIT).decode('utf-8','replace'), err.read(LIMIT).decode('utf-8','replace')
        # Accept only an untruncated standard unittest summary with the registered count.
        # A test can print misleading output: this is qualification, not authentication.
        summary = re.search(r'(?m)^Ran (\d+) tests? in [0-9.]+s\n\nOK\n\Z', stderr)
        observed_count = int(summary.group(1)) if summary else None
        complete = observed_count == expected_count and len(stdout.encode('utf-8')) < LIMIT and len(stderr.encode('utf-8')) < LIMIT
        classification = 'timeout' if timed_out else ('test_or_execution_failure' if proc.returncode else ('passed' if complete else 'incomplete_or_unexpected_suite'))
        return {'version':1,'revision':revision,'suite':suite,'manifest_sha256':hashlib.sha256(raw).hexdigest(),'sources':sources,'command':cmd,'python':sys.version,'platform':platform.platform(),'started_unix':started,'elapsed_seconds':elapsed,'timeout_seconds':timeout,'exit_code':proc.returncode,'expected_count':expected_count,'observed_count':observed_count,'classification':classification,'stdout':stdout,'stderr':stderr,'output_limit_bytes_per_stream':LIMIT}

def main():
    p = argparse.ArgumentParser(); p.add_argument('--revision', required=True); p.add_argument('--suite', required=True); p.add_argument('--receipt', required=True)
    a = p.parse_args(); receipt = run(a.revision, a.suite)
    Path(a.receipt).write_text(json.dumps(receipt, indent=2, sort_keys=True)+'\n')
    print(json.dumps({k:receipt[k] for k in ('revision','suite','classification','exit_code','elapsed_seconds')}))
    return 0 if receipt['classification'] == 'passed' else 1
if __name__ == '__main__':
    sys.exit(main())
