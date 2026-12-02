"""The docked hangar scene's reflection probe (Tr2ReflectionProbe: renderFrequency, lockPosition, position) in the
station hangar, then in a seeded Astrahus, and each 0.5 s through a board of a new Rifter there."""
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

def vec(value):
    try:
        return [round(float(x), 2) for x in value]
    except Exception:
        try:
            return round(float(value), 3)
        except Exception:
            return str(value)[:80]

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def probe_state():
    scene = sm.GetService('sceneManager').GetActiveScene()
    p = getattr(scene, 'reflectionProbe', None)
    if p is None:
        return {'scene': type(scene).__name__, 'probe': None}
    out = {'scene': type(scene).__name__, 'probe': type(p).__name__}
    for k in ('renderFrequency', 'lockPosition', 'position', 'enabled', 'display', 'resolution', 'size', 'nearClip', 'farClip'):
        if hasattr(p, k):
            out[k] = safe(lambda: vec(getattr(p, k)))
    cam = sm.GetService('sceneManager').GetActiveCamera()
    out['eye'] = safe(lambda: vec(cam.eyePosition))
    return out

def measure():
    station = session.stationid
    slash = sm.RemoteSvc('slash')
    views = sm.GetService('viewState')
    sid = None
    out = {}
    try:
        out['station'] = safe(probe_state)
        seeded = str(slash.SlashCmd('/upwell seed astrahus CodexProbe14495'))
        match = re.search(r'(?<!\d)\d{10,}(?!\d)', seeded)
        if match is None:
            return {'fixtureError': seeded, 'out': out}
        sid = long(match.group(0))
        slash.SlashCmd('/upwell state %d shield_vulnerable' % sid)
        slash.SlashCmd('/tr me %d' % sid)
        if not wait_for(lambda: session.structureid == sid and views.GetView('hangar').shipBehaviour.playerDock.dockMultiEffect is not None, tries=900, ms=50):
            return {'fixtureError': 'No dock', 'out': out}
        blue.synchro.SleepWallclock(12000)
        out['structure'] = safe(probe_state)
        slash.SlashCmd('/ship Rifter')
        blue.synchro.SleepWallclock(3000)
        sinv = sm.GetService('invCache').GetInventoryFromId(sid)
        newest = safe(lambda: max(i.itemID for i in sinv.List(const.flagHangar) if i.typeID == 587))
        safe(lambda: sm.GetService('structureDocking').ActivateShip(newest))
        samples = []
        t0 = blue.os.GetWallclockTime()
        for _ in xrange(24):
            s = safe(probe_state)
            if isinstance(s, dict):
                s['ms'] = (blue.os.GetWallclockTime() - t0) / 10000
            samples.append(s)
            blue.synchro.SleepWallclock(500)
        out['board'] = samples
        return out
    except Exception:
        import traceback
        out['fixtureError'] = traceback.format_exc()
        return out
    finally:
        if sid:
            slash.SlashCmd('/tr me %d' % station)
            wait_for(lambda: session.stationid == station)
            slash.SlashCmd('/upwell remove %d' % sid)

result = measure()
