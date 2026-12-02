"""Seed a throwaway Astrahus, dock at it and list every controller of the hangar model (its own, its children's and its
effect children's, a Tr2ControllerReference read through its controller): name, where it sits and each machine's state,
counted by those; then transport back and remove the structure."""
import blue
import re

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

def ctl_rows(ctls, where, rows):
    for ctl in (ctls or []):
        ctl = getattr(ctl, 'controller', None) or ctl
        states = sorted('%s=%s' % (str(m.name), safe(lambda: str(m.currentState.name))) for m in (getattr(ctl, 'stateMachines', None) or []))
        key = '%s @ %s | %s' % (str(getattr(ctl, 'name', '')), where, ', '.join(states))
        rows[key] = rows.get(key, 0) + 1

def walk(o, rows, depth=0):
    if depth > 10:
        return
    for c in children(o):
        ctl_rows(getattr(c, 'controllers', None), str(getattr(c, 'name', '')), rows)
        walk(c, rows, depth + 1)

def measure():
    station = session.stationid
    slash = sm.RemoteSvc('slash')
    views = sm.GetService('viewState')
    sid = None
    try:
        seeded = str(slash.SlashCmd('/upwell seed astrahus CodexControllers14475'))
        match = re.search(r'(?<!\d)\d{10,}(?!\d)', seeded)
        if match is None:
            return {'fixtureError': seeded}
        sid = long(match.group(0))
        slash.SlashCmd('/upwell state %d shield_vulnerable' % sid)
        slash.SlashCmd('/tr me %d' % sid)
        if not wait_for(lambda: session.structureid == sid, tries=900):
            return {'fixtureError': 'not docked at %d' % sid}
        blue.synchro.SleepWallclock(25000)
        model = views.GetView('hangar').activeHangarModel
        rows = {}
        ctl_rows(getattr(model, 'controllers', None), 'model', rows)
        walk(model, rows)
        return dict(structure=sid, model=type(model).__name__, count=sum(rows.values()), rows=rows)
    except Exception:
        import traceback
        return {'fixtureError': traceback.format_exc()}
    finally:
        if sid:
            slash.SlashCmd('/tr me %d' % station)
            wait_for(lambda: session.stationid == station)
            slash.SlashCmd('/upwell remove %d' % sid)

result = measure()
