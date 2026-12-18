"""Pull verified production updates. Install a reviewed, pinned copy outside the checkout."""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time

STATE = Path('/var/lib/legalcareerist-release')
REPO = 'rudenkovila090-ship-it/legalcareerist'
URL = 'https://github.com/' + REPO + '.git'
APP = 'legalcareerist-api'
HOST = 'legalcareerist.ru'
UNIT = 'legalcareerist-release'
CATALOGS = ('material-catalog.json', 'vacancy-catalog.json', 'event-catalog.json')
WORKFLOW = '.github/workflows/production.yml'
CONTENT_ROOT = Path('/var/www/legalcareerist/server/content')


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def run(*args, **kw):
    return subprocess.check_output(args, timeout=kw.pop('timeout', 90), **kw)


def git(*args):
    return run('git', '--git-dir', STATE/'git', *args, timeout=300)


def get(path):
    return run('curl', '-fsS', '--max-time', '12', '--resolve', HOST+':443:127.0.0.1',
               'https://'+HOST+path)


def api():
    require(json.loads(get('/api/health')).get('ok') is True, 'API health failed')


def runtime():
    apps = [a for a in json.loads(run('pm2', 'jlist')) if a['name'] == APP]
    require(len(apps) == 1 and apps[0]['pm2_env']['status'] == 'online', 'Check PM2 '+APP)
    script = Path(apps[0]['pm2_env']['pm_exec_path']).resolve(strict=True)
    require(script.name == 'index.js' and script.parent.name == 'server', 'Unexpected PM2 path')
    return script.parent, apps[0]['pid']


def webroot(server):
    html = get('/')
    require(b'/assets/' in html, 'Unexpected home page')
    conf = run('nginx', '-T').decode()
    paths = {server.parent/'dist'}
    paths.update(Path(s) for s in re.findall(r'(?m)^\s*root\s+(/[^;\s]+)\s*;', conf))
    roots = {p.resolve() for p in paths if (p/'index.html').is_file()
             and (p/'index.html').read_bytes() == html}
    active = {Path(s).resolve() for s in re.findall(r'(?m)^\s*root\s+(/[^;\s]+)\s*;', conf)}
    roots &= active
    require(len(roots) == 1, 'Cannot identify unique nginx root: '+str(roots))
    root = roots.pop()
    require(root != server and server not in root.parents and root not in server.parents
            and len(root.parts) >= 3, 'Unsafe web root')
    return root


def digest(data):
    return hashlib.sha256(data).hexdigest()


def write(path, data, mode=0o600, owner=None):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as out:
        tmp = Path(out.name)
        try:
            out.write(data)
            out.flush()
            if owner:
                os.fchown(out.fileno(), *owner)
            os.fchmod(out.fileno(), mode)
            os.fsync(out.fileno())
            os.replace(tmp, path)
        finally:
            if tmp.exists():
                tmp.unlink()


def verified(sha):
    url = ('https://api.github.com/repos/'+REPO+'/actions/runs?event=push'
           '&branch=production&head_sha='+sha+'&per_page=50')
    runs = json.loads(run('curl', '-fsS', '--max-time', '25', url))['workflow_runs']
    matches = [r for r in runs if r['head_sha'] == sha and r['head_branch'] == 'production'
               and r['event'] == 'push' and r['path'] == WORKFLOW
               and r['head_repository'] and r['head_repository']['full_name'] == REPO]
    if not matches or matches[0]['status'] != 'completed':
        return False
    require(matches[0]['conclusion'] == 'success', 'GitHub checks failed: '+matches[0]['html_url'])
    return True


def head():
    out = run('git', 'ls-remote', '--exit-code', URL, 'refs/heads/production').split()
    require(len(out) == 2 and re.fullmatch(b'[a-f0-9]{40}', out[0]), 'Invalid production ref')
    return out[0].decode()


def build(sha, scratch):
    # No PM2 environment, credentials or access to production data in the build.
    dest = scratch/'source'
    dest.mkdir()
    archive = scratch/'source.tar'
    with archive.open('wb') as out:
        subprocess.run(['git', '--git-dir', STATE/'git', 'archive', sha], check=True, stdout=out)
    run('tar', '-xf', archive, '-C', dest)
    require(not any(p.is_symlink() for p in dest.rglob('*')), 'Unexpected source symlink')
    run('systemd-run', '--quiet', '--wait', '--pipe', '--collect', '--service-type=exec',
        '-p', 'DynamicUser=yes', '-p', 'PrivateTmp=yes', '-p', 'ProtectHome=yes',
        '-p', 'ProtectSystem=strict', '-p', 'InaccessiblePaths='+str(STATE)+' '+str(SERVER),
        '-p', 'RuntimeMaxSec=900', '-p', 'BindReadOnlyPaths='+str(dest)+':/mnt',
        '-p', 'ReadWritePaths=/srv', '-p', 'BindPaths='+str(scratch/'out')+':/srv',
        '-E', 'PATH='+os.environ['PATH'], '/bin/bash', '-ec',
        'export HOME=/tmp; mkdir /tmp/site; cd /tmp/site; cp -R /mnt/. .; '
        'npm ci --ignore-scripts --no-audit --no-fund; npm run build; '
        'cp -R dist "$1/"; cp server/data/*-catalog.json "$1/"',
        'build', '/srv', timeout=960)
    return scratch/'out'


def changes(old, new):
    paths = git('diff', '--no-renames', '--name-only', '-z', old, new).decode().split('\0')[:-1]
    backend, catalogs, frontend = [], [], False
    for name in paths:
        if name.startswith(('server/package', 'server/data/', 'server/.env')):
            raise RuntimeError('Manual review required: '+name)
        if name.startswith('server/') and not name.startswith(('server/tests/', 'server/scripts/')):
            require(name == 'server/index.js' or name.startswith(('server/lib/', 'server/assets/', 'server/content/')),
                    'Unknown server path: '+name)
            backend.append(name)
        if name.startswith(('src/', 'public/', 'index.html', 'vite.config.', 'package', 'tsconfig',
                            'scripts/export-vacancy-catalog.', 'scripts/generate-sitemap.')):
            frontend = True
        for source, key in [('events','event'), ('materials','material'), ('vacancies','vacancy')]:
            if name == 'src/data/'+source+'.ts':
                catalogs.append(key+'-catalog.json')
    return backend, catalogs, frontend


def blob(ref, name):
    info = git('ls-tree', ref, '--', name)
    if not info:
        return None
    require(info.startswith((b'100644 blob ', b'100755 blob ')), 'Expected regular file: '+name)
    return git('show', ref+':'+name)


def checked(root, name):
    target = root/name
    # The running release keeps resident knowledge files in the established
    # shared content directory through server/content. Permit writes only
    # beneath that one canonical directory; all other symlink paths stay blocked.
    if root == SERVER and name.startswith('content/'):
        resolved = target.resolve()
        require(CONTENT_ROOT.is_dir() and CONTENT_ROOT.resolve() == CONTENT_ROOT and
                root in target.parents and CONTENT_ROOT in resolved.parents and
                not target.is_symlink() and (not target.exists() or target.is_file()),
                'Unsafe content path: '+str(target))
        return target
    require(target.resolve() == target and root in target.parents and
            (not target.exists() or target.is_file()), 'Unsafe path: '+str(target))
    return target


def data_identity():
    # PM2 releases can share a persistent directory via a server/data link.
    root = (SERVER/'data').resolve(strict=True)
    info = root.stat()
    require(root.is_dir() and len(root.parts) >= 3 and
            root != SERVER and root not in SERVER.parents and
            root != WEB and WEB not in root.parents and root not in WEB.parents
            and root != STATE and not (info.st_mode & 0o002), 'Unsafe data directory: '+str(root))
    if (SERVER/'data').is_symlink():
        require(root.name == 'data' or any((root/n).is_file() and not (root/n).is_symlink()
                for n in (*CATALOGS, 'event-leads.json', 'prodamus-webhooks.jsonl')),
                'Unrecognized bot data directory: '+str(root))
    return dict(path=str(root), device=info.st_dev, inode=info.st_ino)


def pinned_data(cfg):
    require(cfg.get('data') == data_identity(), 'Bot data directory changed, check server/data')
    return Path(cfg['data']['path'])


def catalog(root, name):
    require(name in CATALOGS, 'Unknown catalog')
    return checked(root, name)


def plan(old, new, cfg, scratch):
    backend, catalogs, frontend = changes(old, new)
    files = []
    for name in backend:
        p = checked(SERVER, name[7:])
        before, after = blob(old, name), blob(new, name)
        require(after is not None, 'Manual deletion required: '+name)
        current = p.read_bytes() if p.exists() else None
        require(current in (before, after), 'Local changes: '+name)
        if current != after:
            files.append((p, current, after))
    if frontend:
        out = scratch/'out'
        out.mkdir(mode=0o777)
        out.chmod(0o777)
        built = build(new, scratch)
        require(not any(p.is_symlink() for p in built.rglob('*')), 'Unsafe build')
        for name in catalogs:
            p = catalog(pinned_data(cfg), name)
            after = (built/name).read_bytes()
            require(isinstance(json.loads(after), list), 'Bad catalog')
            current = p.read_bytes() if p.exists() else None
            if current != after:
                require(cfg['catalogs'][name] == digest(current or b''), 'Local catalog changed: '+name)
                files.append((p, current, after))
        dist = built/'dist'
        require(b'/assets/' in (dist/'index.html').read_bytes(), 'Missing site entry')
        require(webroot(SERVER) == WEB and cfg['index'] == digest((WEB/'index.html').read_bytes()),
                'Site changed outside deployment')
        for src in sorted(dist.rglob('*'), key=lambda p:p == dist/'index.html'):
            if src.is_dir():
                continue
            name = src.relative_to(dist)
            require(src.is_file() and not any(x.startswith('.') for x in name.parts), 'Unsafe output')
            p = checked(WEB, name)
            current = p.read_bytes() if p.exists() else None
            after = src.read_bytes()
            if current != after:
                files.append((p, current, after))
    return files


def snapshot(sha):
    identity = data_identity()
    return dict(sha=sha, data=identity, server=str(SERVER), web=str(WEB), index=digest((WEB/'index.html').read_bytes()),
                catalogs={name:digest(p.read_bytes() if p.exists() else b'')
                          for name in CATALOGS
                          for p in [catalog(Path(identity['path']),name)]})


def restart():
    previous = runtime()[1]
    run('pm2', 'restart', APP)
    for _ in range(25):
        time.sleep(2)
        try:
            root, pid = runtime()
            require(root == SERVER and pid != previous, 'PM2 did not restart')
            api()
            time.sleep(2)
            require(runtime()[1] == pid, 'PM2 unstable')
            return
        except Exception:
            continue
    raise RuntimeError('PM2 health timeout')


def publish(files, cfg, sha):
    data = pinned_data(cfg)
    backup = Path(tempfile.mkdtemp(prefix='backup-', dir=STATE))
    manifest = []
    for i,(p, before, after) in enumerate(files):
        if before is not None:
            (backup/str(i)).write_bytes(before)
        manifest.append([str(p), digest(after)])
    (backup/'files.json').write_text(json.dumps(manifest))
    (backup/'previous.json').write_text(json.dumps(cfg))
    journal = STATE/'pending'
    write(journal, str(backup).encode())
    print('Backup:', backup, flush=True)
    saved = []
    bot = any(SERVER in p.parents or p.parent == data for p,_,_ in files)
    try:
        for p, before, after in files:
            if p.parent == data:
                require(catalog(pinned_data(cfg),p.name) == p, 'Unexpected catalog path')
            require((p.read_bytes() if p.exists() else None) == before, 'Concurrent change: '+str(p))
            p.parent.mkdir(exist_ok=True, parents=True)
            info = p.stat() if p.exists() else p.parent.stat()
            mode = 0o644 if WEB in p.parents or before is None else info.st_mode & 0o777
            owner = (info.st_uid, info.st_gid)
            write(p, after, mode, owner)
            saved.append((p,before,after,info.st_mode & 0o777,owner))
        if bot:
            restart()
        api()
        require(get('/') == (WEB/'index.html').read_bytes(), 'Wrong published index')
        for path in re.findall(rb'(?:src|href)="(/assets/[\w.-]+)"', get('/')):
            require(get(path.decode()) == (WEB/path.decode()[1:]).read_bytes(), 'Wrong asset')
        # Preserve the old drift markers for files untouched by this release.
        cfg = dict(cfg, sha=sha, catalogs=cfg['catalogs'].copy())
        for p,_,after in files:
            if p == WEB/'index.html':
                cfg['index'] = digest(after)
            elif p.parent == data:
                cfg['catalogs'][p.name] = digest(after)
        write(STATE/'current', json.dumps(cfg).encode())
    except BaseException:
        for p,before,after,mode,owner in reversed(saved):
            require(p.read_bytes() == after, 'Manual recovery required: '+str(backup))
            if before is None:
                p.unlink()
            else:
                write(p, before, mode, owner)
        if bot and saved:
            restart()
        write(STATE/'failed', sha.encode())
        journal.unlink()
        raise
    journal.unlink()


def install():
    global SERVER, WEB
    require(not (STATE/'current').exists(), 'Already installed')
    require(os.path.isdir('/run/systemd/system'), 'systemd required')
    require(not any(c in os.environ['PATH'] for c in '\n%" '), 'Unexpected PATH')
    for cmd in ('node','npm','pm2','git','nginx','systemd-run','curl','tar'):
        require(shutil.which(cmd), 'Missing '+cmd)
    SERVER, _ = runtime()
    WEB = webroot(SERVER)
    api()
    initial = snapshot(sys.argv[2])
    print('Bot:', SERVER, 'Site:', WEB, 'Data:', initial['data']['path'], flush=True)
    require(head() == sys.argv[2] and verified(sys.argv[2]), 'Check production revision and GitHub Actions')
    run('git','init','--bare','-q',STATE/'git')
    git('fetch','--depth=1',URL,sys.argv[2])
    git('update-ref','refs/heads/base',sys.argv[2])
    require(git('rev-parse',sys.argv[2]+':ops/deploy.py').strip() ==
            run('git','hash-object',__file__).strip(), 'Installer mismatch')
    with tempfile.TemporaryDirectory(dir='/var/cache') as tmp:
        scratch = Path(tmp)
        (scratch/'out').mkdir()
        (scratch/'out').chmod(0o777)
        out = build(sys.argv[2], scratch)
        require((out/'dist/index.html').is_file(), 'Build failed')
    require(initial == snapshot(sys.argv[2]), 'Live files changed during setup')
    write(STATE/'deploy.py',Path(__file__).read_bytes())
    unit = Path('/etc/systemd/system')/UNIT
    write(unit.with_suffix('.service'), f"""[Unit]
Description=Verified legalcareerist.ru release
After=network-online.target
[Service]
Type=oneshot
TimeoutStartSec=30min
Environment="PATH={os.environ['PATH']}"
Environment=HOME=/root
Environment=GIT_TERMINAL_PROMPT=0
ExecStart=/usr/bin/python3 {STATE}/deploy.py sync
""".encode(), 0o644)
    write(unit.with_suffix('.timer'), b"""[Unit]
Description=Check legalcareerist production every two minutes
[Timer]
OnBootSec=2min
OnUnitInactiveSec=2min
AccuracySec=10s
[Install]
WantedBy=timers.target
""", 0o644)
    run('systemctl','daemon-reload')
    write(STATE/'current',json.dumps(initial).encode())
    try:
        run('systemctl','enable','--now',UNIT+'.timer')
        run('systemctl','is-active',UNIT+'.timer')
    except Exception:
        (STATE/'current').unlink()
        raise
    print('AUTOUPDATE_READY', sys.argv[2], 'No live files changed.')


def sync():
    global SERVER, WEB
    require(not (STATE/'pending').exists(), 'Unfinished deployment, inspect pending backup')
    cfg = json.loads((STATE/'current').read_text())
    old, new = cfg['sha'], head()
    if old == new:
        return
    require(not (STATE/'failed').exists() or (STATE/'failed').read_text() != new,
            'Failed release blocked until next commit')
    if not verified(new):
        print('Waiting for checks:', new)
        return
    git('fetch','--no-tags',URL,'refs/heads/production:refs/heads/verified')
    require(git('rev-parse','refs/heads/verified').decode().strip() == new, 'Newer push')
    git('merge-base','--is-ancestor',old,new)
    require(blob(old,WORKFLOW)==blob(new,WORKFLOW),'Review changed workflow manually')
    SERVER, WEB = Path(cfg['server']), Path(cfg['web'])
    require(runtime()[0] == SERVER, 'PM2 path changed')
    pinned_data(cfg)
    api()
    with tempfile.TemporaryDirectory(dir='/var/cache') as tmp:
        files = plan(old,new,cfg,Path(tmp))
        require(head() == new, 'Newer push')
        if files:
            publish(files,cfg,new)
        else:
            write(STATE/'current',json.dumps(dict(cfg,sha=new)).encode())
    print('Applied',new,len(files),'files')


if __name__ == '__main__':
    os.umask(0o022)
    require(os.geteuid()==0, 'Run as root')
    STATE.mkdir(mode=0o700, exist_ok=True)
    require(STATE.resolve()==STATE and STATE.stat().st_uid==0 and not STATE.stat().st_mode & 0o077,
            'Expected private state directory')
    with (STATE/'lock').open('w') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        if len(sys.argv)==3 and sys.argv[1]=='install' and re.fullmatch('[0-9a-f]{40}',sys.argv[2]):
            install()
        elif sys.argv[1:]==['sync']:
            sync()
        else:
            sys.exit('Usage: deploy.py install <production SHA> | sync')
