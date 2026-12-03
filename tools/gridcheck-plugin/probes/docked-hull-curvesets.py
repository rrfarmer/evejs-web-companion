"""The docked hull's curve sets, which shipStandard's CurveSetTime reads (Tr2ControllerExpression CurveSetTime: the owner's
GetCurveSetDuration(name), or GetRangeDuration(set, range) for "set/range"): each set's name, its duration as the
owner gives it, its ranges (name, start, end, the owner's range duration), and its curves' count and longest key time
where readable - the ship's own sets and, as EveSpaceObject2::GetCurveSetDuration takes them, its children's and effect
children's (recursively). Read only."""
import blue

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def text(v):
    try:
        return unicode(v)[:120].encode('utf-8')
    except Exception:
        return str(v)[:120]

def num(v):
    try:
        return round(float(v), 4)
    except Exception:
        return text(v)

def measure():
    view = sm.GetService('viewState').GetView('hangar')
    model = None
    for _ in xrange(30):
        model = getattr(view, 'activeShipModel', None)
        if model is not None:
            break
        blue.synchro.SleepWallclock(500)
    if model is None:
        return {'fixtureError': 'no active ship model'}
    sets = []
    def walk(o, path, depth=0):
        if o is None or depth > 6:
            return
        for cs in (getattr(o, 'curveSets', None) or []):
            name = text(getattr(cs, 'name', ''))
            ranges = [dict(name=text(getattr(r, 'name', '')), start=num(safe(lambda: r.startTime)), end=num(safe(lambda: r.endTime)))
                      for r in (getattr(cs, 'ranges', None) or [])]
            sets.append(dict(path=path, name=name, maxCurve=num(safe(lambda: cs.GetMaxCurveDuration())), curves=safe(lambda: len(cs.curves)),
                             playing=safe(lambda: bool(cs.isPlaying)), ranges=ranges))
        for attr in ('children', 'effectChildren', 'objects'):
            for i, c in enumerate(getattr(o, attr, None) or []):
                walk(c, '%s/%s[%d]:%s:%s' % (path, attr, i, type(c).__name__, text(getattr(c, 'name', ''))[:40]), depth + 1)
    walk(model, 'ship')
    asked = {}
    for key in ('Normal2Warp', 'ShipStandard', 'Warp2Normal'):
        asked[key] = num(safe(lambda: model.GetCurveSetDuration(key)))
    for key in ('Normal2Warp', 'Warp2Normal'):
        asked['ShipStandard/' + key] = num(safe(lambda: model.GetRangeDuration('ShipStandard', key)))
    return dict(ship=session.shipid, model=type(model).__name__, sets=sets, asked=asked,
                dir=[a for a in dir(model) if 'Duration' in a or 'CurveSet' in a][:20])

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
