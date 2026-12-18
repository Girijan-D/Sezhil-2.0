"""Pi hardware counters. Never send hostnames, IPs or serial numbers."""
from pathlib import Path
from time import monotonic, sleep
import secrets
from shutil import disk_usage

def number(path, divisor):
    try:
        return round(int(Path(path).read_text()) / divisor)
    except (OSError, ValueError):
        return -1

def counters():
    ticks = list(map(int, Path('/proc/stat').read_text().splitlines()[0].split()[1:9]))
    traffic = sum(sum(map(int, line.split(':')[1].split()[::8][:2]))
                  for line in Path('/proc/net/dev').read_text().splitlines()[2:]
                  if line.split(':')[0].strip() != 'lo')
    return monotonic(), sum(ticks), ticks[3]+ticks[4], traffic

def sample():
    path = Path.home()/'.config/sezhil/station-id'
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        path.write_text(secrets.token_hex(8))
    data = dict(id=path.read_text().strip(), cpu=-1, ram=-1, kbps=-1,
                temp=number('/sys/class/thermal/thermal_zone0/temp',100),
                mhz=number('/sys/devices/system/cpu/cpu0/cpufreq/scaling_cur_freq',1000))
    try:
        # Report space available to the account on the Sezhil data volume.
        data['freeBytes'] = disk_usage(path.parent).free
    except OSError:
        pass
    try:
        mem = {line.split(':')[0]:int(line.split()[1]) for line in Path('/proc/meminfo').read_text().splitlines()}
        data['ram'] = round(100*(1-mem['MemAvailable']/mem['MemTotal']))
        t,total,idle,traffic = counters()
        sleep(1)
        now,end,rest,current = counters()
        data['cpu'] = max(0,min(100,round(100*(1-(rest-idle)/max(1,end-total)))))
        data['kbps'] = max(0,round((current-traffic)*8/(now-t)/1000))
    except (OSError,KeyError,ValueError,IndexError):
        pass
    return data
