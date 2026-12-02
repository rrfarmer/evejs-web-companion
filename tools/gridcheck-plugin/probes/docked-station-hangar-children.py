"""GM-transport the pilot to an NPC station (Rens 60004588, the Minmatar mh1 hangar; or Perimeter 60003754, the Caldari ch1) and list the hangar scene's objects and each
one's effect children (names, types), then transport back."""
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

def kids(o):
    out = []
    for path in ('effectChildren', 'objects', 'children'):
        for c in (getattr(o, path, None) or []):
            out.append('%s:%s:%s' % (path, type(c).__name__, getattr(c, 'name', '')))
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
        scene = safe(lambda: view.activeHangarScene)
        objs = safe(lambda: [(type(o).__name__, str(getattr(o, 'name', ''))) for o in scene.objects])
        detail = {}
        for o in (getattr(scene, 'objects', None) or []):
            k = kids(o)
            if k:
                detail['%s:%s' % (type(o).__name__, getattr(o, 'name', ''))] = dict(count=len(k), names=sorted(set(k))[:80])
        return dict(station=session.stationid, objects=objs, children=detail)
    except Exception:
        import traceback
        return {'fixtureError': traceback.format_exc()}
    finally:
        if home and home != dest:
            slash.SlashCmd('/tr me %d' % home)
            wait_for(lambda: session.stationid == home, tries=900)

result = measure()
