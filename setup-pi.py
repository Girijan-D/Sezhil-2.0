"""Configure Sezhil in the current Raspberry Pi OS desktop account."""
import os
from pathlib import Path
import shutil
import sys
from pi import regions

root = Path(__file__).resolve().parent
config = Path.home() / '.config'
entry = config / 'autostart' / 'sezhil.desktop'
settings = config / 'sezhil' / 'plants.txt'

if sys.argv[1:] == ['--disable']:
    entry.unlink(missing_ok=True)
    sys.exit('Sezhil automatic launch disabled.')
if os.geteuid() == 0:
    sys.exit('Run as your desktop user without sudo.')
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
settings.write_text(allocation, encoding='utf8')
entry.parent.mkdir(parents=True, exist_ok=True)
script = str(root / 'pi.py').replace('%','%%')
if any(c in script for c in '"$\u0060\\\n'):
    sys.exit('Move Sezhil to a simple folder name first.')
entry.write_text('[Desktop Entry]\nType=Application\nName=Sezhil camera\n'
                 f'Exec=python3 "{script}" --station\nTerminal=false\n', encoding='utf8')
print('Ready for desktop login:', ', '.join(p['id'] for p in plants))
print('Keep this folder in place. Enable desktop auto-login and reboot.')
