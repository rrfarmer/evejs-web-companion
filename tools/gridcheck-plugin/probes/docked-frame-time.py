"""The client's frame time docked: in the station hangar and in a seeded Astrahus, the wall-clock time between
successive frames (blue.synchro.Yield resumes once a frame) over 5 s each, as median / 90th percentile / max."""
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

def frames(seconds=5.0):
    gaps = []
    last = blue.os.GetWallclockTime()
    end = last + int(seconds * 10000000)
    while True:
        blue.synchro.Yield()
        now = blue.os.GetWallclockTime()
        gaps.append((now - last) / 10000.0)
        last = now
        if now >= end:
            break
    gaps.sort()
    n = len(gaps)
    return dict(frames=n, medianMs=round(gaps[n // 2], 2), p90Ms=round(gaps[int(n * 0.9)], 2), maxMs=round(gaps[-1], 2))

def measure():
    station = session.stationid
    slash = sm.RemoteSvc('slash')
    views = sm.GetService('viewState')
    sid = None
    out = {}
    try:
        blue.synchro.SleepWallclock(5000)
        out['station'] = frames()
        seeded = str(slash.SlashCmd('/upwell seed astrahus CodexFrames14497'))
        match = re.search(r'(?<!\d)\d{10,}(?!\d)', seeded)
        if match is None:
            out['fixtureError'] = seeded
            return out
        sid = long(match.group(0))
        slash.SlashCmd('/upwell state %d shield_vulnerable' % sid)
        slash.SlashCmd('/tr me %d' % sid)
        if not wait_for(lambda: session.structureid == sid and views.GetView('hangar').shipBehaviour.playerDock.dockMultiEffect is not None, tries=900, ms=50):
            out['fixtureError'] = 'No dock'
            return out
        blue.synchro.SleepWallclock(20000)
        out['structure'] = frames()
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
