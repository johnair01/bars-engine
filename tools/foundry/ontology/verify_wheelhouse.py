"""Offline candidate-wheel verification; this never grants authorization.

Only run on an isolated host with a trusted interpreter and pip. Wheel metadata
and resolution are examined without installing packages or using a network.
"""
import argparse
import email.parser
import hashlib
import io
import json
import os
import re
import stat
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

NAME = re.compile(r'^[A-Za-z0-9]+(?:[-_.][A-Za-z0-9]+)*$')
VERSION = re.compile(r'^[A-Za-z0-9][A-Za-z0-9._+!-]*$')
DIGEST = re.compile(r'^[a-f0-9]{64}$')
MAX_WHEEL = 64 * 1024 * 1024
MAX_TOTAL = 128 * 1024 * 1024


def reject_direct_dependencies(data):
    # --no-index alone does not prevent a dependency declared as a direct URL.
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        entries = [x for x in archive.infolist() if x.filename.count('/') == 1
                   and x.filename.endswith('.dist-info/METADATA')]
        if len(entries) != 1 or entries[0].file_size > 1024 * 1024:
            raise ValueError('invalid wheel metadata')
        metadata = email.parser.BytesParser().parsebytes(archive.read(entries[0]))
        if metadata.defects:
            raise ValueError('invalid wheel metadata')
        for dependency in metadata.get_all('Requires-Dist', []):
            if '@' in dependency or '://' in dependency:
                raise ValueError('direct dependency refused')


def normalize(name):
    return re.sub(r'[-_.]+', '-', name).lower()


def verify(manifest, wheelhouse):
    packages = manifest.get('packages') if isinstance(manifest, dict) else None
    if not isinstance(packages, list) or not 1 <= len(packages) <= 64:
        raise ValueError('invalid packages')
    wheelhouse = Path(wheelhouse).resolve(strict=True)
    if not wheelhouse.is_dir():
        raise ValueError('wheelhouse is not a directory')
    seen, wheels, requirements, total = {}, set(), [], 0
    with tempfile.TemporaryDirectory(prefix='fl004-wheelcheck-') as tmp:
        temp = Path(tmp)
        for p in packages:
            if not isinstance(p, dict):
                raise ValueError('invalid package')
            name, version, wheel, digest = (p.get(k) for k in ('name', 'version', 'wheel', 'sha256'))
            if not isinstance(name, str) or not NAME.fullmatch(name) or not isinstance(version, str) or not VERSION.fullmatch(version):
                raise ValueError('invalid package identity')
            if not isinstance(wheel, str) or Path(wheel).name != wheel or not wheel.endswith('.whl') or not isinstance(digest, str) or not DIGEST.fullmatch(digest):
                raise ValueError('invalid wheel identity')
            key = normalize(name)
            if key in seen or wheel in wheels:
                raise ValueError('duplicate package or wheel')
            seen[key] = version
            wheels.add(wheel)
            fd = os.open(wheelhouse / wheel, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
            with os.fdopen(fd, 'rb') as f:
                st = os.fstat(f.fileno())
                if not stat.S_ISREG(st.st_mode) or st.st_size > MAX_WHEEL:
                    raise ValueError('invalid wheel file')
                data = f.read(MAX_WHEEL + 1)
            total += len(data)
            if len(data) != st.st_size or total > MAX_TOTAL or hashlib.sha256(data).hexdigest() != digest:
                raise ValueError('wheel integrity failure')
            reject_direct_dependencies(data)
            (temp / wheel).write_bytes(data)
            requirements.append(f'{name}=={version} --hash=sha256:{digest}')
        req = temp / 'requirements.txt'
        req.write_text('\n'.join(requirements) + '\n', encoding='utf-8')
        report = temp / 'report.json'
        cmd = [sys.executable, '-I', '-m', 'pip', '--isolated', 'install', '--dry-run',
               '--ignore-installed', '--no-index', '--find-links', str(temp), '--require-hashes',
               '--disable-pip-version-check', '--report', str(report), '-r', str(req)]
        run = subprocess.run(cmd, cwd=temp, capture_output=True, text=True, timeout=60,
                             env={'PATH': '/usr/bin:/bin', 'HOME': '/nonexistent', 'LANG': 'C.UTF-8'})
        if run.returncode:
            return {'status': 'refused', 'reason': 'offline-resolution-failed',
                    'authorityGranted': False, 'resolverExitCode': run.returncode,
                    'resolverStderr': run.stderr[-8192:]}
        result = json.loads(report.read_text(encoding='utf-8'))
        actual = {normalize(x['metadata']['name']): x['metadata']['version'] for x in result['install']}
        if actual != seen:
            raise ValueError('resolver closure mismatch')
        return {'status': 'verified-local-candidate', 'packages': actual,
                'artifactCount': len(packages), 'artifactBytes': total,
                'authorityGranted': False, 'runtimeQualified': False}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('manifest')
    parser.add_argument('wheelhouse')
    args = parser.parse_args()
    try:
        result = verify(json.loads(Path(args.manifest).read_text(encoding='utf-8')), args.wheelhouse)
    except (OSError, ValueError, KeyError, zipfile.BadZipFile, subprocess.TimeoutExpired) as exc:
        result = {'status': 'refused', 'reason': type(exc).__name__, 'authorityGranted': False}
    print(json.dumps(result, sort_keys=True))
    return 0 if result['status'] == 'verified-local-candidate' else 1


if __name__ == '__main__':
    sys.exit(main())
