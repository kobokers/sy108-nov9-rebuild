#!/usr/bin/env python3
"""Install or restore only the two verified LuCI UI files."""
import argparse
import hashlib
import os
from pathlib import Path
import tempfile
import stat

BASE = Path(__file__).resolve().parent
FILES = {'overview.js': 'www/luci-static/resources/view/udx/overview.js',
         'sy108ca.js': 'www/luci-static/resources/sy108ca.js'}
BACKUP = 'root/sy108-dashboard-v4-backup'

def publish(path, data, st):
    fd, name = tempfile.mkstemp(prefix='.sy108-ui-', dir=path.parent)
    try:
        with os.fdopen(fd, 'wb') as f:
            f.write(data)
            f.flush()
            os.fchown(f.fileno(), st.st_uid, st.st_gid)
            os.fchmod(f.fileno(), stat.S_IMODE(st.st_mode))
            os.fsync(f.fileno())
        os.replace(name, path)
    finally:
        if os.path.exists(name): os.unlink(name)

def deploy(root, rollback=False):
    backup = root / BACKUP
    if backup.is_symlink(): raise ValueError('Backup directory is a symlink')
    if rollback and not backup.is_dir(): raise ValueError('No V4 backup found')
    backup.mkdir(mode=0o700, exist_ok=True)
    import fcntl
    lock_path = backup / '.lock'
    if lock_path.is_symlink(): raise ValueError('Unexpected lock symlink')
    with lock_path.open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        plan = []
        for name, rel in FILES.items():
            path, saved = root / rel, backup / name
            if path.is_symlink() or saved.is_symlink(): raise ValueError('Unexpected symlink: '+name)
            original = (BASE/'baseline'/name).read_bytes()
            updated = (BASE/'payload'/name).read_bytes()
            before = path.read_bytes()
            if before not in (original, updated): raise ValueError('Unexpected live version: '+str(path)+'; no UI files changed')
            if saved.exists() and saved.read_bytes() != original: raise ValueError('Backup mismatch: '+name)
            if (rollback or (before == updated and original != updated)) and not saved.exists(): raise ValueError('Required original backup missing: '+name)
            plan.append((path,saved,before,original,original if rollback else updated,path.stat()))
        for path,saved,before,original,wanted,st in plan:
            if not saved.exists(): publish(saved,original,st)
            if saved.read_bytes() != original: raise OSError('Backup verification failed')
        changed=[]
        try:
            for path,saved,before,original,wanted,st in plan:
                if before != wanted:
                    publish(path,wanted,st)
                    changed.append((path,before,st))
                if path.read_bytes()!=wanted: raise OSError('Verification failed: '+str(path))
        except Exception:
            for path,before,st in reversed(changed): publish(path,before,st)
            raise
        for path,_,_,_,wanted,_ in plan:
            print(hashlib.sha256(wanted).hexdigest(),path)
        print('V3 UI restored.' if rollback else 'V4 dashboard installed and verified.')
        print('Backup:',backup)
        print('No modem, NV, CA configuration, or service changes performed.')

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--rollback',action='store_true')
    args=parser.parse_args()
    deploy(Path('/'),args.rollback)
