"""Dock an Astrahus, give four Rifters and board them in turn (structureDocking.ActivateShip); before each plain switch
read the camera test PlaceShip makes (BaseSpaceCamera.IsPointWithinViewAngle(dock.translation, 75) for every free small
dock, and the squared distance of its camera exit from the player dock's), then sample the switch: the new dock, its
multi-effect's variables and curve sets' times, the ship's clip sphere and overlays."""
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
        return [round(float(x), 3) for x in value]
    except Exception:
        try:
            return round(float(value), 3)
        except Exception:
            return None

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def dist_sq(a, b):
    return sum((float(a[i]) - float(b[i])) ** 2 for i in range(3))

def me_state(me):
    if me is None:
        return None
    return dict(vars=safe(lambda: dict((v.name, vec(v.value)) for c in me.controllers for v in c.variables if v.name in ('materialize', '_previousState', 'docked', 'materializeDelay'))),
                times=safe(lambda: dict((c.name, [vec(c.scaledTime), bool(c.isPlaying)]) for c in me.curveSets if c.name in ('docking_cs', 'materialize_cs', 'play_start'))))

def ship_state(model):
    if model is None:
        return None
    return dict(clip=vec(getattr(model, 'clipSphereFactor', None)), clip2=vec(getattr(model, 'clipSphereFactor2', None)),
                clipCenter=vec(getattr(model, 'clipSphereCenter', None)), act=vec(getattr(model, 'activationStrength', None)),
                overlays=safe(lambda: [overlay_state(o) for o in model.overlayEffects]))

def overlay_state(o):
    def params(e):
        return dict((p.name, vec(p.value)) for p in (getattr(e, 'parameters', None) or []) if p.name in ('NoiseFactors', 'FxColor', 'BaseColor'))
    return dict(name=getattr(o, 'name', None), csTime=safe(lambda: vec(o.curveSet.scaledTime)), csPlaying=safe(lambda: bool(o.curveSet.isPlaying)),
                transparent=safe(lambda: [params(e) for e in o.transparentEffects]), additive=safe(lambda: [params(e) for e in o.additiveEffects]))

def camera_test(behaviour):
    cam = behaviour.GetCamera()
    player = behaviour.playerDock
    out = []
    for dock in behaviour.smallDocks:
        if dock.isActive:
            continue
        out.append(dict(dock=vec(dock.translation), inView=safe(lambda: bool(cam.IsPointWithinViewAngle(dock.translation, 75))),
                        exitDistSq=safe(lambda: round(dist_sq(dock.cameraExitPoint, player.cameraExitPoint)))))
    return dict(eye=safe(lambda: vec(cam.eyePosition)), atPoint=safe(lambda: vec(cam.atPosition)), player=vec(player.translation), free=out)

def measure():
    station = session.stationid
    slash = sm.RemoteSvc('slash')
    views = sm.GetService('viewState')
    sid = None
    try:
        seeded = str(slash.SlashCmd('/upwell seed astrahus CodexSwitchView14405'))
        match = re.search(r'(?<!\d)\d{10,}(?!\d)', seeded)
        if match is None:
            return {'fixtureError': seeded}
        sid = long(match.group(0))
        slash.SlashCmd('/tr me %d' % sid)
        if not wait_for(lambda: session.structureid == sid and views.GetView('hangar').shipBehaviour.playerDock.dockMultiEffect is not None, tries=900):
            return {'fixtureError': 'No player dock'}
        blue.synchro.SleepWallclock(16000)
        for _ in range(4):
            slash.SlashCmd('/ship Rifter')
            blue.synchro.SleepWallclock(1200)
        inv = sm.GetService('invCache').GetInventoryFromId(sid)
        rifters = safe(lambda: [i.itemID for i in inv.List(const.flagHangar) if i.typeID == 587])
        if not isinstance(rifters, list) or len(rifters) < 3:
            return {'fixtureError': 'Too few Rifters', 'rifters': rifters}
        sm.GetService('structureDocking').ActivateShip(rifters[0])
        wait_for(lambda: views.GetView('hangar').GetActiveShipTypeID() == 587, tries=200)
        blue.synchro.SleepWallclock(22000)
        switches = []
        for itemID in rifters[1:]:
            view = views.GetView('hangar')
            behaviour = view.shipBehaviour
            test = safe(lambda: camera_test(behaviour))
            oldDock = behaviour.playerDock
            start = blue.os.GetWallclockTime()
            sm.GetService('structureDocking').ActivateShip(itemID)
            samples = []
            for _ in xrange(60):
                view = views.GetView('hangar')
                behaviour = view.shipBehaviour
                dock = behaviour.playerDock
                samples.append(dict(ms=(blue.os.GetWallclockTime() - start) / 10000, moved=dock is not oldDock,
                                    dock=safe(lambda: vec(dock.translation)) if dock is not None else None,
                                    me=safe(lambda: me_state(dock.dockMultiEffect)) if dock is not None else None,
                                    ship=safe(lambda: ship_state(view.activeShipModel))))
                blue.synchro.SleepWallclock(500)
            switches.append(dict(itemID=itemID, test=test, samples=samples))
        return dict(rifters=rifters, switches=switches)
    except Exception:
        import traceback
        return {'fixtureError': traceback.format_exc()}
    finally:
        if sid:
            slash.SlashCmd('/tr me %d' % station)
            wait_for(lambda: session.stationid == station)
            slash.SlashCmd('/upwell remove %d' % sid)

result = measure()
