"""Configure Sezhil in the current Raspberry Pi OS desktop account."""
import os
from getpass import getpass
from pathlib import Path
import shutil
import sys
from pi import regions

root = Path(__file__).resolve().parent
config = Path.home() / '.config'
entry = config / 'autostart' / 'sezhil.desktop'
settings = config / 'sezhil' / 'plants.txt'

def pair_preview():
    """Verify the operator once and pair the dedicated camera identity."""
    import json
    import re
    import secrets
    from urllib.error import HTTPError
    from urllib.request import Request, urlopen

    station_file = settings.parent / 'station-id'
    settings.parent.mkdir(parents=True, exist_ok=True)
    if not station_file.exists():
        with station_file.open('x') as output:
            output.write(secrets.token_hex(8))
    station = station_file.read_text().strip()
    if not re.fullmatch(r'[a-f0-9]{16}', station):
        sys.exit('Invalid local station ID. Check the existing station configuration.')
    private = settings.parent / 'previewcredentials.json'
    local = root / 'previewcredentials.mjs'
    if (local.exists() or local.is_symlink()) and local.resolve() != private.resolve():
        sys.exit('The local preview credential path is already in use.')
    api_key = json.loads((root / 'firebase-web.json').read_text())['apiKey']

    def sign_in(email, password):
        url = 'https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + api_key
        body = json.dumps(dict(email=email, password=password, returnSecureToken=True)).encode()
        try:
            with urlopen(Request(url, data=body, headers={'Content-Type':'application/json'}), timeout=20) as response:
                return json.load(response)
        except HTTPError as error:
            sys.exit('Firebase sign-in failed (HTTP %s). Check the operator password and station account.' % error.code)

    operator = sign_in('operator@sezhil-fefd0.firebaseapp.com', 'Sezhil2!' + getpass('Dashboard operator password: '))
    headers = {'Authorization':'Bearer ' + operator['idToken'], 'Content-Type':'application/json'}
    writer = 'https://firestore.googleapis.com/v1/projects/sezhil-fefd0/databases/(default)/documents/previewWriters/' + station
    try:
        with urlopen(Request(writer, headers=headers), timeout=20) as response:
            existing = json.load(response)['fields']['uid']['stringValue']
    except HTTPError as error:
        if error.code != 404:
            sys.exit('Could not check Firebase pairing (HTTP %s). Check Firebase rules.' % error.code)
        existing = None
    if existing and not private.exists():
        sys.exit('This station is already paired. Restore its private credentials or contact the Firebase owner.')
    if not private.exists():
        email = 'pi-' + secrets.token_hex(16) + '@stations.sezhil.invalid'
        password = secrets.token_urlsafe(32) + 'aA7!'
        payload = dict(email=email, password=password, returnSecureToken=True)
        req = Request('https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=' + api_key,
                      data=json.dumps(payload).encode(), headers={'Content-Type': 'application/json'})
        try:
            with urlopen(req, timeout=20) as response:
                uid = json.load(response)['localId']
        except HTTPError as error:
            sys.exit('Firebase station enrollment failed (HTTP %s). Check Email/Password sign-in and quota.' % error.code)
        fd = os.open(private, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        with os.fdopen(fd, 'w') as stream:
            json.dump(dict(apiKey=api_key, uid=uid, email=email, password=password), stream)
    creds = json.loads(private.read_text())
    session = sign_in(creds['email'], creds['password'])
    if session['localId'] != creds['uid'] or existing and existing != creds['uid']:
        sys.exit('Preview account mismatch. Existing pairing was preserved.')
    if not existing:
        body = json.dumps({'fields':{'uid':{'stringValue':creds['uid']}}}).encode()
        req = Request(writer + '?currentDocument.exists=false', data=body, method='PATCH', headers=headers)
        try:
            with urlopen(req, timeout=20) as response:
                json.load(response)
        except HTTPError as error:
            sys.exit('Could not pair camera (HTTP %s). Check Firestore rules and retry.' % error.code)
    if not local.is_symlink():
        local.symlink_to(private)
    print('Station ID:', station)
    print('Preview writer UID:', creds['uid'])
    print('Firebase preview pairing verified. Keep the credential file private.')

if sys.argv[1:] == ['--disable']:
    entry.unlink(missing_ok=True)
    sys.exit('Sezhil automatic launch disabled.')
if os.geteuid() == 0:
    sys.exit('Run as your desktop user without sudo.')
if sys.argv[1:] == ['--pair-preview']:
    pair_preview()
    sys.exit(0)
if len(sys.argv) > 2:
    sys.exit('Usage: python3 setup-pi.py [B1V1P1]')
allocation = sys.argv[1] if len(sys.argv)==2 else (settings.read_text().strip() if settings.exists() else 'B1V1P1')
try:
    plants = regions(allocation)
except ValueError as error:
    sys.exit(str(error))
for tool in ('chromium', 'rpicam-still'):
    if not shutil.which(tool):
        sys.exit('Raspberry Pi OS Desktop needs ' + tool)
settings.parent.mkdir(parents=True, exist_ok=True)
pair_preview()
settings.write_text(allocation, encoding='utf8')
entry.parent.mkdir(parents=True, exist_ok=True)
script = str(root / 'pi.py').replace('%','%%')
if any(c in script for c in '"$\u0060\\\n'):
    sys.exit('Move Sezhil to a simple folder name first.')
entry.write_text('[Desktop Entry]\nType=Application\nName=Sezhil camera\n'
                 f'Exec=python3 "{script}" --station\nTerminal=false\n', encoding='utf8')
print('Ready for desktop login:', ', '.join(p['id'] for p in plants))
print('Keep this folder in place. Enable desktop auto-login and reboot.')
