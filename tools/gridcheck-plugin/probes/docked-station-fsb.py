"""At Jita IV - Moon 4 - Caldari Navy Assembly Plant 60003760 read every hangar controller holding fsb_fxToggle or
firstShipBoarding (the model's and its children's, through a Tr2ControllerReference's controller): the values and each
machine's state, 20 s after the dock."""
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

def ctl_rows(ctls, where, out):
    for ctl in (ctls or []):
        ctl = getattr(ctl, 'controller', None) or ctl
        vars_ = dict((str(v.name), safe(lambda: float(v.value))) for v in (getattr(ctl, 'variables', None) or []))
        if 'fsb_fxToggle' in vars_ or 'firstShipBoarding' in vars_:
            states = dict((str(m.name), safe(lambda: str(m.currentState.name))) for m in (getattr(ctl, 'stateMachines', None) or []))
            out.append(dict(where=where, name=str(getattr(ctl, 'name', '')), fsb=vars_.get('fsb_fxToggle'), first=vars_.get('firstShipBoarding'), states=states))

def walk(o, out, depth=0):
    if depth > 8:
        return out
    for c in children(o):
        ctl_rows(getattr(c, 'controllers', None), str(getattr(c, 'name', '')), out)
        walk(c, out, depth + 1)
    return out

def read(model):
    out = []
    ctl_rows(getattr(model, 'controllers', None), 'model', out)
    return dict(rows=walk(model, out))

def measure():
    home = session.stationid
    dest = 60003760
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
        return dict(station=session.stationid, model=type(model).__name__, steps=steps)
    except Exception:
        import traceback
        return {'fixtureError': traceback.format_exc()}
    finally:
        if home and home != dest:
            slash.SlashCmd('/tr me %d' % home)
            wait_for(lambda: session.stationid == home, tries=900)

result = measure()
