#!/usr/bin/python3
"""SY108 CA control through the existing udx.cellular operation broker."""
import fcntl, json, os, re, subprocess, sys, time

CONFIG = '/etc/sy108-ca.json'
STATE = '/tmp/sy108-ca-status.json'
REFRESH = '/tmp/sy108-ca-refresh.json'
MASK = 0x400
MEASURE = '/tmp/sy108-lte-measurement.json'
MEASURE_LOCK = '/tmp/sy108-lte-measurement.lock'


def read(path, default):
    try:
        with open(path) as f: return json.load(f)
    except (OSError, ValueError): return default

def save(path, data):
    tmp = path + '.' + str(os.getpid()) + '.tmp'
    with open(tmp, 'w') as f: json.dump(data, f)
    os.chmod(tmp, 0o600)
    os.replace(tmp, path)

def config():
    return read(CONFIG, {'target': None, 'restore': False, 'revision': ''})

def ubus(method, args=None):
    p = subprocess.run(['ubus','-t','8','call','udx.cellular',method,json.dumps(args or {})], stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=12)
    if p.returncode: raise RuntimeError('udx.cellular ' + method + ': ' + p.stderr.decode(errors='replace').strip()[:160])
    return json.loads(p.stdout)

def at(wire):
    # Only fixed commands, never accept arbitrary AT input from RPC clients.
    if wire not in ('AT+SPLTECFG?', 'AT+SPUECAT=0','AT+SPCAINFO?', 'AT+SPENGMD=0,6,0','AT+CFUN?', 'AT+SPLTECFG=1,11','AT+SPLTECFG=0,11','AT+CFUN=0','AT+CFUN=1'):
        raise ValueError('Unsupported command')
    deadline = time.monotonic() + 75
    while True:
        reply = ubus('at_debug', {'command':wire,'timeout':15})
        if reply.get('busy') and time.monotonic() < deadline:
            time.sleep(0.6); continue
        if not reply.get('accepted'): raise RuntimeError(wire + ': broker rejected request')
        break
    if reply.get('duplicate'):
        row = reply
    else:
        ref = {'id':reply['operation_id'],'boot_id':reply['boot_id'],'broker_id':reply['broker_id']}
        while True:
            if time.monotonic() >= deadline: raise RuntimeError(wire + ': operation uncertain; not resubmitted')
            row = ubus('operation_status',ref)
            if not row.get('accepted'): raise RuntimeError(wire + ': invalid receipt')
            if row.get('state') not in ('queued','running'): break
            time.sleep(0.5)
    result = row.get('result') or {}
    if row.get('state') != 'complete' or result.get('success') is not True or result.get('uncertain'):
        raise RuntimeError(wire + ': ' + str(result.get('error') or row.get('error') or 'operation failed or uncertain')[:160])
    return result.get('response','')

def number(raw, prefix, base=10):
    pat = r'^\s*' + re.escape(prefix) + (r'\s*0x([0-9a-fA-F]{1,8})\s*$' if base == 16 else r'\s*([0-9]+)\s*$')
    m = re.search(pat, raw, re.M)
    if not m: raise ValueError('Invalid ' + prefix + ' response')
    return int(m.group(1),base)

def carriers(raw):
    # Engineering response begins with parallel band, EARFCN and PCI lists.
    # These are reported carriers, not proof of active SCell data scheduling.
    m = re.search(r'^\s*(?:\+SPENGMD:\s*)?(\d+(?:,\d+)*)-(\d+(?:,\d+)*)-(\d+(?:,\d+)*)(?=-|\s|$)', raw, re.M)
    if not m: return None
    a,b,c = [list(map(int,g.split(','))) for g in m.groups()]
    if not (len(a)==len(b)==len(c) and 1<=len(a)<=8): return None
    if any(not (1<=band<=88 and 0<=arfcn<=262143 and 0<=pci<=503) for band,arfcn,pci in zip(a,b,c)): return None
    return [{'band': 'B'+str(band), 'earfcn':arfcn,'pci':pci} for band,arfcn,pci in zip(a,b,c)]

def carrier_measurements(raw):
    rows = carriers(raw)
    if rows is None:
        return None
    # The controller decoder defines rows 3, 4 and 33 as centi-dB measurements.
    # Require a full parallel row before assigning any value to a carrier.
    lines = re.findall(r'^\s*(?:\+SPENGMD:\s*)?([0-9,-]+)\s*$', raw, re.M)
    if len(lines) != 1:
        return rows
    matrix = []
    remaining = lines[0]
    while remaining:
        match = re.match(r'-?\d+(?:,-?\d+)*(?=-|$)', remaining)
        if not match:
            return rows
        matrix.append(match.group())
        remaining = remaining[match.end() + 1:]
    if '-'.join(matrix) != lines[0] or len(matrix) < 3:
        return rows
    # Match the individual signed integers with an explicit row delimiter.
    # A separator followed by a negative integer is represented by two hyphens.
    for name, index, low, high in (
        ('rsrp', 3, -16000, -2000),
        ('rsrq', 4, -5000, 1000),
        ('sinr', 33, -5000, 5000),
    ):
        if index >= len(matrix):
            continue
        values = [int(value) for value in matrix[index].split(',')]
        if len(values) == len(rows):
            for row, value in zip(rows, values):
                if low <= value <= high:
                    row[name] = value / 100
    return rows

def sample():
    s={'sample_uptime':time.monotonic(),'errors':{}}
    queries = [('bitmap','AT+SPLTECFG?',lambda x:number(x,'+SPLTECFG:',16)),('category','AT+SPUECAT=0',lambda x:number(x,'+SPUECAT:')),('ca_info','AT+SPCAINFO?',lambda x: re.search(r'\+SPCAINFO:\s*(\d+\s*,\s*\d+)',x).group(1)),('carriers','AT+SPENGMD=0,6,0',carrier_measurements)]
    for key,cmd,parse in queries:
        try:
            s[key]=parse(at(cmd))
            if s[key] is None: raise ValueError('Unrecognized response')
            if key == 'carriers': s['carrier_sample_uptime'] = time.monotonic()
        except Exception as e: s[key]=None; s['errors'][key]=str(e)[:180]
    if s.get('bitmap') is not None: s['enabled']=bool(s['bitmap'] & MASK)
    return s

def apply(target):
    if type(target) is not bool: raise ValueError('Invalid target')
    if number(at('AT+CFUN?'),'+CFUN:') != 1: raise RuntimeError('Radio not on; no change made')
    before=number(at('AT+SPLTECFG?'),'+SPLTECFG:',16)
    wanted=(before | MASK) if target else (before & ~MASK)
    if before==wanted: return 'Already set; no write or radio restart'
    at('AT+SPLTECFG=%d,11' % int(target))
    after=number(at('AT+SPLTECFG?'),'+SPLTECFG:',16)
    if after!=wanted: raise RuntimeError('Unexpected configuration readback; no radio restart')
    # Confirm radio is still on; do not override airplane mode.
    if number(at('AT+CFUN?'),'+CFUN:') != 1: raise RuntimeError('Bit changed but radio is now off; restart radio manually if needed')
    at('AT+CFUN=0')
    try: at('AT+CFUN=1')
    except Exception as e: raise RuntimeError('CFUN=0 succeeded; CFUN=1 failed or uncertain; check radio locally: '+str(e))
    if number(at('AT+SPLTECFG?'),'+SPLTECFG:',16)!=wanted: raise RuntimeError('Configuration did not survive radio restart')
    return 'Applied and verified after radio restart'

def worker():
    cfg=config(); seen=cfg.get('revision',''); pending=bool(cfg.get('restore') and type(cfg.get('target')) is bool); boot_pending=pending
    last_refresh=None; next_sample=0; state={'phase':'starting','message':'Waiting for cellular controller'}
    save(STATE,state)
    while True:
        cfg=config(); rev=cfg.get('revision','')
        if rev!=seen:
            seen=rev; pending=type(cfg.get('target')) is bool; boot_pending=False
        req=read(REFRESH,{}).get('revision')
        if req!=last_refresh: last_refresh=req; next_sample=0
        try:
            live=ubus('status'); ready=(live.get('cfun')==1 and (live.get('sim') or {}).get('state')=='READY')
        except Exception: ready=False
        if pending:
            if ready:
                pending=False; boot_pending=False
                state={'phase':'applying','message':'Applying saved CA preference; cellular service may disconnect briefly'}; save(STATE,state)
                try: state={'phase':'done','message':apply(cfg['target'])}
                except Exception as e: state={'phase':'error','message':str(e)[:400]}
                next_sample=0
            elif not boot_pending:
                pending=False; state={'phase':'error','message':'Radio/SIM not ready. No write attempted; apply again when connected.'}; save(STATE,state)
            else:
                state={'phase':'waiting','message':'Startup restore waiting for radio on and SIM ready'}; save(STATE,state)
        if ready and time.monotonic()>=next_sample:
            try:
                state['sample']=sample()
                if state.get('phase') in ('starting','waiting'): state.update(phase='ready',message='Read-only status collected')
            except Exception as e: state['sample']={'sample_uptime':time.monotonic(),'errors':{'sample':str(e)}}
            save(STATE,state); next_sample=time.monotonic()+60
        elif not ready and state.get('sample'):
            state.pop('sample',None); save(STATE,state); next_sample=0
        time.sleep(5)

def measure_lte():
    """Read one LTE matrix using the broker; never change configuration."""
    live = ubus('status')
    if (live.get('cfun') != 1 or (live.get('sim') or {}).get('state') != 'READY'
            or live.get('state') == 'uncertain'):
        raise RuntimeError('Radio or SIM unavailable')
    if read(STATE, {}).get('phase') in ('applying', 'waiting', 'starting'):
        raise RuntimeError('CA worker is not ready for a measurement')
    rows = carrier_measurements(at('AT+SPENGMD=0,6,0'))
    if not rows or not any(any(k in row for k in ('rsrp', 'rsrq', 'sinr')) for row in rows):
        raise ValueError('No usable LTE signal matrix')
    if read(STATE, {}).get('phase') == 'applying':
        raise RuntimeError('CA change in progress; measurement discarded')
    return {'status':'ok', 'sample_uptime':time.monotonic(), 'carriers':rows}


def collect_measurement():
    try:
        result = measure_lte()
    except Exception as exc:
        result = {'status':'unavailable', 'reason':str(exc)[:180]}
    save(MEASURE, result)
    return result


def queue_measurement():
    # Hold a lock across the detached child lifetime, including broker polling.
    # The old worker can remain running; the broker serializes read operations.
    with open(MEASURE_LOCK, 'a') as lock:
        try:
            fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return False
        save(MEASURE, {'status':'pending','requested_uptime':time.monotonic()})
        try:
            subprocess.Popen([sys.executable, os.path.abspath(__file__), 'measure-lte-job'],
                stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                start_new_session=True, pass_fds=(lock.fileno(),))
        except Exception as exc:
            save(MEASURE, {'status':'unavailable','reason':str(exc)[:180]})
            raise
    return True


def rpc():
    if sys.argv[1]=='list':
        print(json.dumps({'status':{},'configure':{'target':True,'restore':True},'refresh':{}})); return
    if sys.argv[1]!='call' or len(sys.argv)!=3: raise ValueError('Unsupported RPC')
    method=sys.argv[2]; args=json.load(sys.stdin) if method=='configure' else {}
    if method=='status':
        s=read(STATE,{'phase':'offline','message':'CA helper not running'}); s['config']=config(); s['now_uptime']=time.monotonic(); s['lte_measurement']=read(MEASURE, {}); print(json.dumps(s)); return
    if method=='configure':
        if isinstance(args, dict):
            args.pop('ubus_rpc_session', None)
        if not isinstance(args, dict) or set(args)!= {'target','restore'} or any(type(args[k]) is not bool for k in args): raise ValueError('Expected boolean target and restore')
        save(CONFIG,dict(args,revision=str(time.time_ns())))
    elif method=='refresh':
        if read(STATE, {}).get('phase') == 'applying': raise RuntimeError('CA change in progress')
        if queue_measurement(): save(REFRESH,{'revision':str(time.time_ns())})
    else: raise ValueError('Unknown method')
    print(json.dumps({'accepted':True}))

if __name__=='__main__':
    if len(sys.argv)>1 and sys.argv[1]=='worker': worker()
    elif sys.argv[1:]==['measure-lte-job']: collect_measurement()
    else:
        try: rpc()
        except Exception as e: print(json.dumps({'accepted':False,'error':str(e)[:300]})); sys.exit(1)
