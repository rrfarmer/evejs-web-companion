"""GM-transport the pilot to Perimeter 60003754 (the Caldari ch1 hangar), set the hangar model's suppression controller
variable to 0.2, 0.6, 1.0 and back to 0 as hangarView.updateCorruptionAndSuppressionStates does, and after each read
the CH1_isSupressed container: its loaded Suppression_CH1 effect, each suppression_N.0 container's display, the
suppression_cs curve set's state and the model's bobPlay; then transport back."""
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

def read(model):
    root = find(model, 'CH1_isSupressed')
    if root is None:
        return {'error': 'no CH1_isSupressed'}
    out = dict(kids=[str(getattr(c, 'name', '')) for c in children(root)])
    eff = find(root, 'Suppression_CH1')
    if eff is None:
        return out
    stages = {}
    for i in range(1, 6):
        c = find(eff, 'suppression_%d.0' % i)
        stages[str(i)] = None if c is None else dict(display=safe(lambda: bool(c.display)), n=len(children(c)))
    out['stages'] = stages
    sets = []
    for cs in (getattr(eff, 'curveSets', None) or []):
        sets.append(dict(name=str(getattr(cs, 'name', '')), playing=safe(lambda: bool(cs.isPlaying)),
                         time=safe(lambda: float(cs.scaledTime)), range=safe(lambda: str(getattr(cs, 'rangeName', '')))))
    out['curveSets'] = sets
    return out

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
        for v in (0.2, 0.6, 1.0, 0.0):
            model.SetControllerVariable('suppression', v)
            blue.synchro.SleepWallclock(6000)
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
