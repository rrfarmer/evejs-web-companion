"""GM-transport the pilot to Perimeter 60003754 (the Caldari ch1 hangar), set the hangar model's suppression to 0.6 and sample
the police bobs' CTRL_bob controllers (bobPlay, bobMood, each machine's current state) every 3 s for 24 s, then set it back to
0 and transport back."""
import blue

def wait_for(predicate, tries=600, ms=100):
    for _ in xrange(tries):
        try:
            if predicate():
                return True
        except Exception:
            pass
        blue.synchro.SleepWallclock(ms)
    return False

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def children(o):
    out = []
    for path in ('effectChildren', 'objects', 'children'):
        out.extend(getattr(o, path, None) or [])
    return out

def find(o, name, depth=0):
    if depth > 8:
        return None
    for c in children(o):
        if getattr(c, 'name', '') == name:
            return c
        hit = find(c, name, depth + 1)
        if hit is not None:
            return hit
    return None

def bobs(o, out, depth=0):
    if depth > 12 or len(out) >= 4:
        return out
    for c in children(o):
        for ctl in (getattr(c, 'controllers', None) or []):
            if getattr(ctl, 'name', '') == 'CTRL_bob':
                vars_ = dict((str(v.name), safe(lambda: float(v.value))) for v in ctl.variables)
                states = dict((str(m.name), safe(lambda: str(m.currentState.name))) for m in ctl.stateMachines)
                out.append(dict(path=str(getattr(c, 'name', '')), bobPlay=vars_.get('bobPlay'), bobMood=vars_.get('bobMood'), states=states))
        bobs(c, out, depth + 1)
    return out

def read(model):
    root = find(model, 'CH1_isSupressed')
    if root is None:
        return {'error': 'no CH1_isSupressed'}
    return dict(bobs=bobs(root, []))

def measure():
    home = session.stationid
    dest = 60003754
    slash = sm.RemoteSvc('slash')
    views = sm.GetService('viewState')
    try:
        if home != dest:
            slash.SlashCmd('/tr me %d' % dest)
            if not wait_for(lambda: session.stationid == dest, tries=900):
                return {'fixtureError': 'not at %d' % dest, 'station': session.stationid}
        blue.synchro.SleepWallclock(20000)
        view = views.GetView('hangar')
        model = view.activeHangarModel
        steps = [dict(value='start', read=read(model))]
        model.SetControllerVariable('suppression', 0.6)
        for t in range(8):
            blue.synchro.SleepWallclock(3000)
            steps.append(dict(value=(t + 1) * 3, read=read(model)))
        model.SetControllerVariable('suppression', 0.0)
        return dict(station=session.stationid, model=type(model).__name__, steps=steps)
    except Exception:
        import traceback
        return {'fixtureError': traceback.format_exc()}
    finally:
        if home and home != dest:
            slash.SlashCmd('/tr me %d' % home)
            wait_for(lambda: session.stationid == home, tries=900)

result = measure()
