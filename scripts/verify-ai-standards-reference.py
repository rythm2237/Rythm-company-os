#!/usr/bin/env python3
"""Verify an authorized private source, without fetching or copying anything."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

LOCK = Path(__file__).resolve().parents[1] / '.ai-standards-lock.json'

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def verify(root, lock, export_only):
    if not root.is_dir():
        raise ValueError('Private source directory missing')
    if not export_only:
        head = subprocess.check_output(['git', '-C', str(root), 'rev-parse', 'HEAD'], text=True, stderr=subprocess.DEVNULL).strip()
        if head != lock['commit']:
            raise ValueError('Source commit mismatch')
        if subprocess.check_output(['git', '-C', str(root), 'status', '--porcelain', '--untracked-files=all'], text=True).strip():
            raise ValueError('Private source checkout is not clean')
    for name, key in [('VERSION', 'version_sha256'), ('manifest.json', 'manifest_sha256')]:
        p = root / name
        if p.is_symlink() or sha(p) != lock[key]:
            raise ValueError('Approved metadata differs: ' + name)
    manifest = json.loads((root / 'manifest.json').read_text())
    if manifest['bundle_version'] != lock['bundle_version'] or manifest['skills'] != lock['skills']:
        raise ValueError('Manifest differs')
    files = {}
    for item in lock['skills']:
        name = item['name']
        if not name or Path(name).name != name or name in ('.','..'):
            raise ValueError('Invalid skill name')
        prefix = root / '.agents' / 'skills' / name
        if not prefix.is_dir() or prefix.is_symlink() or not (prefix / 'SKILL.md').is_file():
            raise ValueError('Required skill missing')
        for p in prefix.rglob('*'):
            if p.is_symlink():
                raise ValueError('Symlink source refused')
            if p.is_file():
                files[p.relative_to(root).as_posix()] = sha(p)
    digest = hashlib.sha256(json.dumps(files, sort_keys=True, separators=(',', ':')).encode()).hexdigest()
    if len(files) != lock['approved_skill_file_count'] or digest != lock['approved_skill_tree_sha256']:
        raise ValueError('Approved skill bytes differ')
    return len(files)

def main():
    args = argparse.ArgumentParser()
    args.add_argument('--root', default=os.environ.get('AI_STANDARDS_ROOT'))
    args.add_argument('--export-bytes-only', action='store_true', help='Verify bytes of a separately authenticated export; no commit/host activation claim')
    options = args.parse_args()
    if not options.root:
        print('NOT VERIFIED: AI_STANDARDS_ROOT is required', file=sys.stderr)
        return 2
    try:
        count = verify(Path(options.root).resolve(), json.loads(LOCK.read_text()), options.export_bytes_only)
    except (OSError, ValueError, KeyError, subprocess.SubprocessError) as error:
        print('NOT VERIFIED: ' + str(error), file=sys.stderr)
        return 1
    if options.export_bytes_only:
        print(f'BYTES MATCH ({count} skill files); source commit and activation not established by this command')
    else:
        print(f'PINNED CLEAN CHECKOUT VERIFIED ({count} files); activation not established by this command')
    return 0

if __name__ == '__main__':
    sys.exit(main())
