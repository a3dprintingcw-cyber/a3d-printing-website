"""Weighs every model file the back office is waiting on.

Signs in with this workflow's GitHub token (the back office only lets this
repo, on main, use the /api/slicer routes). This repo is public, so nothing
about the files is printed: only counts.
"""
import json, os, subprocess, sys, tempfile, urllib.request

API = 'https://app.a3dprinting.com/api/slicer'
# Cloudflare turns away Python's default user agent, so say who we are.
UA = 'a3d-weigh/1.0 (+https://github.com/a3dprintingcw-cyber/a3d-printing-website)'
HERE = os.path.dirname(os.path.abspath(__file__))


def token():
    req = urllib.request.Request(os.environ['ACTIONS_ID_TOKEN_REQUEST_URL'] + '&audience=a3d-backoffice',
                                 headers={'Authorization': 'Bearer ' + os.environ['ACTIONS_ID_TOKEN_REQUEST_TOKEN']})
    return json.load(urllib.request.urlopen(req, timeout=30))['value']


def call(tok, path, body=None, raw=False):
    req = urllib.request.Request(API + path, headers={'Authorization': 'Bearer ' + tok, 'content-type': 'application/json', 'User-Agent': UA},
                                 data=json.dumps(body).encode() if body is not None else None)
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read() if raw else json.load(r)


def main(mode):
    try:
        tok = token()
        files = call(tok, '/pending')['files']
    except Exception as e:  # back office down or not deployed yet: try again next run
        print('back office not reachable:', type(e).__name__, getattr(e, 'code', ''))
        files = []
        if mode != 'check':
            return
    if mode == 'check':
        with open(os.environ['GITHUB_OUTPUT'], 'a') as fh:
            fh.write('pending=%d\n' % len(files))
        print('pending:', len(files))
        return
    done = failed = 0
    for f in files:
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, 'model.' + f['ext'])
            try:
                with open(path, 'wb') as fh:
                    fh.write(call(tok, '/files/%d' % f['id'], raw=True))
                out = subprocess.run([sys.executable, os.path.join(HERE, 'weigh.py'), path], capture_output=True, text=True, timeout=1800)
                res = json.loads(out.stdout.strip().splitlines()[-1])
            except Exception as e:
                res = {'error': type(e).__name__}
        call(tok, '/files/%d' % f['id'], res)
        if 'error' in res:
            failed += 1
        else:
            done += 1
    print('weighed:', done, 'failed:', failed)


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'run')
