"""How long the docked hull's shipStandard holds normal2warp outside an Upwell dock flight: in a station hangar the
active ship model's shipStandard controller has IsWarping set to 1 by the model's SetControllerVariable, as the client sets its controller variables (client-side only - a controller variable on the
hangar's model; nothing is asked of the server), its machines' states and variables sampled each 0.25 s for 2 s, then
IsWarping set back to 0 and sampled 36 s more (to see when normal2warp leaves and warp2normal's length; 14593: with IsWarping held 20 s it had not left in 40 s). normal2warp leaves when IsAnimationPlaying of its layer
falls (Tr2ControllerExpression), so its hold is that layer's GetAnimationRemainingTime for a Normal2Warp control
played on an empty layer. The variable is put back to what it was at the end."""
import blue

def vec(value):
    try:
        return round(float(value), 3)
    except Exception:
        return str(value)[:60]

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def standard(model):
    for c in (getattr(model, 'controllers', None) or []):
        c = getattr(c, 'controller', None) or c
        if str(getattr(c, 'name', '')) == 'shipStandard':
            return c
    return None

def read(c):
    return dict(state=[str(getattr(m.currentState, 'name', None)) for m in c.stateMachines],
                vars=dict((str(v.name), vec(v.value)) for v in c.variables))

def measure():
    if not session.stationid:
        return {'fixtureError': 'not in a station'}
    view = sm.GetService('viewState').GetView('hangar')
    model = None
    c = None
    # the hangar may still be loading after the fixture's /tr: the view's model, else a scene object with shipStandard
    for _ in xrange(30):
        model = getattr(view, 'activeShipModel', None)
        if model is None:
            scene = safe(lambda: sm.GetService('sceneManager').GetActiveScene())
            for o in (getattr(scene, 'objects', None) or []):
                if standard(o) is not None:
                    model = o
                    break
        if model is not None:
            break
        blue.synchro.SleepWallclock(500)
    if model is None:
        return {'fixtureError': 'no active ship model', 'view': safe(lambda: str(sm.GetService('viewState').GetCurrentView()))}
    c = standard(model)
    if c is None:
        return {'fixtureError': 'no shipStandard', 'controllers': [str(getattr(getattr(x, 'controller', x), 'name', '')) for x in (model.controllers or [])]}
    var = [v for v in c.variables if str(v.name) == 'IsWarping']
    if not var:
        return {'fixtureError': 'no IsWarping', 'vars': read(c)['vars']}
    var = var[0]
    was = var.value
    out = dict(ship=session.shipid, typeID=safe(lambda: sm.GetService('godma').GetItem(session.shipid).typeID), before=read(c),
               animations=safe(lambda: [str(n) for n in model.animationUpdater.GetAnimationNames()]) if getattr(model, 'animationUpdater', None) else None)
    samples = []
    t0 = blue.os.GetWallclockTime()
    try:
        model.SetControllerVariable('IsWarping', 1.0)
        for _ in xrange(8):
            samples.append(dict(ms=(blue.os.GetWallclockTime() - t0) / 10000, **read(c)))
            blue.synchro.SleepWallclock(250)
        model.SetControllerVariable('IsWarping', 0.0)
        out['offAt'] = (blue.os.GetWallclockTime() - t0) / 10000
        for _ in xrange(144):
            samples.append(dict(ms=(blue.os.GetWallclockTime() - t0) / 10000, enabled=safe(lambda: bool(model.animationUpdater.animationEnabled)), **read(c)))
            blue.synchro.SleepWallclock(250)
    finally:
        safe(lambda: model.SetControllerVariable('IsWarping', float(was)))
    # only the state changes, to keep the result small
    changes = []
    last = None
    for s in samples:
        key = tuple(s['state'])
        if key != last:
            changes.append(dict(ms=s['ms'], state=s['state'], IsWarping=s['vars'].get('IsWarping'), enabled=s.get('enabled')))
            last = key
    out['changes'] = changes
    out['after'] = read(c)
    return out

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
