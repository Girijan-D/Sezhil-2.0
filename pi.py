"""Local display and Camera Module 3 adapter. No external listener, database or ML service."""
import argparse
import http.server
import json
import mimetypes
from pathlib import Path
import re
import shutil
import subprocess
import threading
import webbrowser

ROOT = Path(__file__).resolve().parent
HOST = '127.0.0.1:8765'
camera_lock = threading.Lock()

def regions(value):
    if value.startswith('auto:'):
        count=int(value[5:])
        if not 1<=count<=99999:
            raise ValueError('Use auto:N with a positive position count up to 99999')
        return [dict(id='B1V1P'+str(i+1),box=[i/count,0,1/count,1]) for i in range(count)]
    result = []
    for item in value.split(';'):
        key, _, rect = item.partition(':')
        if not re.fullmatch(r'B[0-9]{1,5}V[0-9]{1,5}P[0-9]{1,5}',key):
            raise ValueError('Use B1V1P1')
        x,y,w,h = map(float,(rect or '0,0,1,1').split(','))
        if not (0<=x<x+w<=1 and 0<=y<y+h<=1):
            raise ValueError('Regions must fit inside the frame')
        for old in result:
            a,b,c,d=old['box']
            if key==old['id'] or (x<a+c and x+w>a and y<b+d and y+h>b):
                raise ValueError('Use distinct IDs and non-overlapping regions')
        result.append(dict(id=key,box=[x,y,w,h]))
    return result

def capture():
    with camera_lock:
        frame = subprocess.run(['rpicam-still','--nopreview','--timeout','2200',
            '--autofocus-mode','auto','--autofocus-on-capture','--width','4608',
            '--height','2592','--encoding','jpg','--quality','94','-o','-'],
            stdout=subprocess.PIPE, check=True, timeout=25).stdout
        if not frame.startswith(b'\xff\xd8'):
            raise ValueError('No JPEG')
        return frame

class Display(http.server.BaseHTTPRequestHandler):
    def send(self, data, mime):
        self.send_response(200)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(data)))
        self.send_header('Cache-Control','no-store')
        self.send_header('Cross-Origin-Resource-Policy','same-origin')
        self.send_header('X-Frame-Options','DENY')
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.headers.get('Host')!=HOST:
            return self.send_error(403)
        name=self.path.split('?')[0].lstrip('/') or 'image.html'
        if name=='status' and self.server.plants:
            from telemetry import sample
            return self.send(json.dumps(sample()).encode(),'application/json')
        if name=='device':
            return self.send(json.dumps(self.server.plants).encode(),'application/json')
        if not re.fullmatch(r'[a-zA-Z0-9_-]+\.(html|js|mjs|css|svg|wasm|tflite)',name) or not (ROOT/name).is_file():
            return self.send_error(404)
        mime={'mjs':'text/javascript','wasm':'application/wasm'}.get(name.split('.')[-1])
        self.send((ROOT/name).read_bytes(),mime or mimetypes.guess_type(name)[0] or 'application/octet-stream')

    def do_POST(self):
        if (self.path!='/capture' or self.headers.get('Host')!=HOST or
            self.headers.get('Origin')!='http://'+HOST or self.headers.get('X-Sezhil')!='capture'
            or not self.server.plants):
            return self.send_error(403)
        try:
            self.send(capture(),'image/jpeg')
        except (ValueError,OSError,subprocess.SubprocessError):
            self.send_error(503,'Check Camera Module 3 and rpicam-still')

if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('--plants',help='B1V1P1 or B1V1P1:0,0,0.5,1;B1V1P2:0.5,0,0.5,1')
    cli.add_argument('--station',action='store_true')
    args=cli.parse_args()
    if args.station:
        args.plants=(Path.home()/'.config/sezhil/plants.txt').read_text().strip()
    plants=regions(args.plants) if args.plants else []
    if plants and not shutil.which('rpicam-still'):
        cli.error('rpicam-still is required on Raspberry Pi OS')
    with http.server.ThreadingHTTPServer(('127.0.0.1',8765),Display) as server:
        server.plants=plants
        url='http://'+HOST+'/image.html'
        print(url,flush=True)
        if args.station:
            profile=Path.home()/'.config/sezhil/chromium'
            subprocess.Popen(['chromium','--user-data-dir='+str(profile),'--no-first-run',
                '--disable-session-crashed-bubble','--disable-background-timer-throttling',
                '--disable-renderer-backgrounding','--headless=new',url+'?station'])
        else:
            webbrowser.open(url)
        server.serve_forever()
