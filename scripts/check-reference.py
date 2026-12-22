"""Reviewed metadata only in CI. Full checks require an external checkout."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
def require(ok, message):
    if not ok:
        raise SystemExit('NOT VERIFIED: ' + message)

def read(path):
    p = ROOT / path
    require(p.resolve() == p and p.is_file(), 'missing or redirected ' + path)
    return p.read_bytes()

args = argparse.ArgumentParser()
args.add_argument('--metadata', action='store_true')
options = args.parse_args()
raw = read('.standards-profile.json')
require(hashlib.sha256(raw).hexdigest() == 'a2f8304e7557088b3ef21e907a8046668d44032c16c96ab44d39777916345f88', 'review profile drift')
profile = json.loads(raw)
for file, key in [('.ai-standards-lock.json','lock_sha256'),
                  ('scripts/verify-ai-standards-reference.py','verifier_sha256')]:
    require(hashlib.sha256(read(file)).hexdigest() == profile[key], 'drift in ' + file)
agents = read('AGENTS.md').decode()
require(all(s in agents for s in ('scripts/check-reference.py', '.standards-profile.json',
        profile['exceptions'], 'NOT VERIFIED')), 'stale instructions')
require(b'python3 scripts/check-reference.py' in read(profile['exceptions']), 'verification instructions')
if os.getenv('GITHUB_REPOSITORY'):
    require(os.environ['GITHUB_REPOSITORY'].split('/')[-1] == profile['project'], 'project mismatch')
if options.metadata:
    print('Local references consistent. Private source NOT VERIFIED.')
else:
    root = Path(os.environ.get('AI_STANDARDS_ROOT') or ROOT).resolve()
    require(root.is_dir() and ROOT not in (root, *root.parents), 'external source required')
    require(Path(subprocess.check_output(['git','-C',str(root),'rev-parse','--show-toplevel'],
                                        text=True).strip()).resolve() == root, 'checkout root')
    require(not (root/'.agents').is_symlink() and not (root/'.agents/skills').is_symlink(), 'redirected skills')
    sys.exit(subprocess.call([sys.executable, str(ROOT/'scripts/verify-ai-standards-reference.py'),
                              '--root', str(root)]))
