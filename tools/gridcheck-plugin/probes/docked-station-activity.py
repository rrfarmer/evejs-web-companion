"""At Jita IV - Moon 4 - Caldari Navy Assembly Plant 60003760 (its own hangar, 24525) read the hangar's CTRL_Jita controller
(activityLevel, its machine's state, the activity effects loaded under its container) 20 s after the dock, then with
activityLevel set to 1, 2, 1 and 0."""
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
            if getattr(ctl, 'name', '') == 'CTRL_Jita':
                vars_ = dict((str(v.name), safe(lambda: float(v.value))) for v in ctl.variables)
                states = dict((str(m.name), safe(lambda: str(m.currentState.name))) for m in ctl.stateMachines)
                out.append(dict(path=str(getattr(c, 'name', '')), vars=vars_, states=states, effects=sorted('%s:%d' % (str(getattr(e, 'name', '')), len(children(e))) for e in children(c) if 'ctivity' in str(getattr(e, 'name', '')) or '_Low' in str(getattr(e, 'name', '')) or '_Med' in str(getattr(e, 'name', '')) or '_High' in str(getattr(e, 'name', '')) or 'traffic_' in str(getattr(e, 'name', '')))))
        controllers(c, out, depth + 1)
    return out

def read(model):
    return dict(jita=controllers(model, []), guests=safe(lambda: len(sm.GetService('station').guests)))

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
        for v in (1, 2, 1, 0):
            model.SetControllerVariable('activityLevel', v)
            blue.synchro.SleepWallclock(8000)
            steps.append(dict(value=v, read=read(model)))
        return dict(station=session.stationid, model=type(model).__name__, steps=steps)
    except Exception:
        import traceback
        return {'fixtureError': traceback.format_exc()}
    finally:
        if home and home != dest:
            slash.SlashCmd('/tr me %d' % home)
            wait_for(lambda: session.stationid == home, tries=900)

result = measure()
