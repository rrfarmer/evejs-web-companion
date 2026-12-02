"""GM-transport the pilot to Perimeter 60003754 (the Caldari ch1 hangar) and read the hangar's Propaganda_Display_CTRL
controllers (variables, each machine's current state) 20 s after the dock and 10 s later, then transport back."""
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

def controllers(o, out, depth=0):
    if depth > 6:
        return out
    for c in children(o):
        for ctl in (getattr(c, 'controllers', None) or []):
            ctl = getattr(ctl, 'controller', None) or ctl
            if getattr(ctl, 'name', '') == 'Propaganda_Display_CTRL':
                vars_ = dict((str(v.name), safe(lambda: float(v.value))) for v in ctl.variables)
                states = dict((str(m.name), safe(lambda: str(m.currentState.name))) for m in ctl.stateMachines)
                out.append(dict(path=str(getattr(c, 'name', '')), vars=vars_, states=states))
        controllers(c, out, depth + 1)
    return out

def read(model):
    return dict(propaganda=controllers(model, []))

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
        steps = [dict(value='docked', read=read(model))]
        blue.synchro.SleepWallclock(10000)
        steps.append(dict(value='later', read=read(model)))
        return dict(station=session.stationid, model=type(model).__name__, steps=steps)
    except Exception:
        import traceback
        return {'fixtureError': traceback.format_exc()}
    finally:
        if home and home != dest:
            slash.SlashCmd('/tr me %d' % home)
            wait_for(lambda: session.stationid == home, tries=900)

result = measure()
