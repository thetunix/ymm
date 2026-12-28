"""Drive a real iPhone Simulator into the background; no UI snapshots are evidence of playback."""
import json, os, subprocess, sys, time
from pathlib import Path
bundle='com.ymm.music'
sdk, app = sys.argv[1:]
def sim(*args, **kw):
    return subprocess.check_output(['xcrun','simctl',*args],text=True,**kw).strip()
def rows(log):
    if not log.exists(): return []
    # Ignore a single partially written line while the native reporter is appending.
    result=[]
    for line in log.read_text().splitlines():
        try: result.append(json.loads(line))
        except ValueError: pass
    return result
def wait(log,desc,predicate,timeout):
    until=time.monotonic()+timeout
    while time.monotonic()<until:
        events=rows(log)
        if any(e.get('event')=='error' or (e.get('event')=='media-error' and not (e.get('mode')=='replacement' and e.get('code')==4)) for e in events):
            raise RuntimeError(f'{desc}: {events}')
        hit=next((e for e in events if predicate(e)),None)
        if hit: return hit
        time.sleep(.25)
    raise RuntimeError(f'{desc}: deadline; observed events {rows(log)}')
sim('install',sdk,app)
sim('launch',sdk,'com.apple.Preferences')  # warm the OS-owned foreground target first
failures=[]
for mode in ('ended','skip','replacement'):
    data=Path(sim('get_app_container',sdk,bundle,'data'))
    log=data/'Documents'/('qa-'+mode+'.jsonl')
    env=dict(os.environ,SIMCTL_CHILD_YMM_QA_MODE=mode)
    sim('launch',sdk,bundle,env=env)
    try:
        def foreground_started():
            return wait(log,'first track playing in foreground',lambda e:e['event']=='started' and e['nativeBackground'] is False,90 if mode=='ended' else 45)
        try:
            foreground_started()
        except RuntimeError as err:
            # One recovery for a cold, freshly booted CoreSimulator ONLY if
            # even the early WK bridge bootstrap produced no events. Never
            # retry media errors, a started probe or any background assertion.
            if mode!='ended' or rows(log) or 'deadline;' not in str(err): raise
            print('Cold simulator launch produced zero telemetry; retrying initial foreground launch once.',flush=True)
            subprocess.run(['xcrun','simctl','terminate',sdk,bundle],check=False)
            if rows(log): raise
            sim('launch',sdk,bundle,env=env)
            foreground_started()
        sim('launch',sdk,'com.apple.Preferences') # Real native app switch. Do not foreground YMM to check results.
        event=wait(log,'second fixture progressing while still backgrounded',lambda e:e['event']=='pass' and e['nativeBackground'] and e['hidden'] and e['sameElement'] and e['id']=='2' and e['pos']>.3,50)
        if mode=='replacement': assert any(e.get('event')=='media-error' and e.get('code')==4 for e in rows(log))
        if mode!='skip':
            assert event['actualEOF'] and any(e['event']=='armed-eof' and e['hidden'] for e in rows(log))
            assert any(e['event']=='ended' and e['hidden'] and e['nativeBackground'] for e in rows(log))
        if mode=='skip': assert any(e['event']=='remote-handler' and e['hidden'] and e['nativeBackground'] for e in rows(log))
        print('PASS iOS Simulator',mode,json.dumps(event),flush=True)
    except Exception as error:
        print('FAIL iOS Simulator',mode,repr(error),flush=True)
        failures.append(mode+': '+repr(error))
    finally:
        print(log.read_text() if log.exists() else 'No probe events',flush=True)
        subprocess.run(['xcrun','simctl','terminate',sdk,bundle],check=False)

if failures: raise RuntimeError('; '.join(failures))
