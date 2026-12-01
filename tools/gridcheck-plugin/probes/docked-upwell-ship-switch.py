"""Dock an Astrahus, give an Osprey and board it (structureDocking.ActivateShip, the inventory's Make Active) and read
the switch as ModularHangarShipBehaviour.PlaceShip / _ReplaceShipInDock run it: the player dock before and after, the
new dock multi-effect's controller variables and curve sets' times, the ship's clip sphere and overlays, and the old
ship and multi-effect in the scene, sampled each 250 ms."""
import blue
import re

# the hull boarded twice in one docking (the second boarding a plain switch)
HULL = 'Rifter'
HULL_TYPE = 587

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

def me_state(me):
    if me is None:
        return None
    return dict(vars=safe(lambda: dict((v.name, vec(v.value)) for c in me.controllers for v in c.variables if not v.name.startswith('_CurveSetTime'))),
                times=safe(lambda: dict((c.name, [vec(c.scaledTime), bool(c.isPlaying)]) for c in me.curveSets)),
                ship=safe(lambda: type(me.parameters.FindByName('docking_ship').object).__name__))

def ship_state(model):
    if model is None:
        return None
    return dict(clip=vec(getattr(model, 'clipSphereFactor', None)), clip2=vec(getattr(model, 'clipSphereFactor2', None)),
                clipCenter=vec(getattr(model, 'clipSphereCenter', None)), act=vec(getattr(model, 'activationStrength', None)),
                overlays=safe(lambda: [getattr(o, 'name', None) or str(getattr(o, 'effectFilePath', '')) for o in model.overlayEffects]),
                display=vec(getattr(model, 'display', None)))

def measure():
    station = session.stationid
    slash = sm.RemoteSvc('slash')
    views = sm.GetService('viewState')
    sid = None
    try:
        seeded = str(slash.SlashCmd('/upwell seed astrahus CodexShipSwitch14402'))
        match = re.search(r'(?<!\d)\d{10,}(?!\d)', seeded)
        if match is None:
            return {'fixtureError': seeded}
        sid = long(match.group(0))
        slash.SlashCmd('/tr me %d' % sid)
        if not wait_for(lambda: session.structureid == sid and views.GetView('hangar').shipBehaviour.playerDock.dockMultiEffect is not None, tries=900):
            return {'fixtureError': 'No player dock'}
        blue.synchro.SleepWallclock(17000)
        given = str(slash.SlashCmd("/ship %s" % HULL))
        blue.synchro.SleepWallclock(1500)
        given2 = str(slash.SlashCmd("/ship %s" % HULL))
        blue.synchro.SleepWallclock(3000)
        inv = sm.GetService('invCache').GetInventoryFromId(sid)
        ospreys = safe(lambda: [i.itemID for i in inv.List(const.flagHangar) if i.typeID == HULL_TYPE])
        if not isinstance(ospreys, list) or len(ospreys) < 2:
            return {'fixtureError': 'No Osprey in the hangar', 'given': given, 'ospreys': ospreys}
        first = safe(lambda: sm.GetService('structureDocking').ActivateShip(ospreys[0]))
        wait_for(lambda: views.GetView('hangar').GetActiveShipTypeID() == HULL_TYPE, tries=200)
        blue.synchro.SleepWallclock(25000)
        view = views.GetView('hangar')
        behaviour = view.shipBehaviour
        before = dict(dock=vec(behaviour.playerDock.translation), me=me_state(behaviour.playerDock.dockMultiEffect), ship=ship_state(view.activeShipModel))
        oldDock = behaviour.playerDock
        oldME = oldDock.dockMultiEffect
        start = blue.os.GetWallclockTime()
        activated = safe(lambda: sm.GetService('structureDocking').ActivateShip(ospreys[-1]))
        samples = []
        for _ in xrange(84):
            view = views.GetView('hangar')
            behaviour = view.shipBehaviour
            dock = behaviour.playerDock
            samples.append(dict(ms=(blue.os.GetWallclockTime() - start) / 10000, type=safe(lambda: view.GetActiveShipTypeID()),
                                dock=safe(lambda: vec(dock.translation)) if dock is not None else None,
                                sameDock=dock is oldDock,
                                me=safe(lambda: me_state(dock.dockMultiEffect)) if dock is not None else None,
                                oldME=me_state(oldME),
                                oldMEInScene=safe(lambda: oldME in behaviour.hangarScene.objects),
                                ship=safe(lambda: ship_state(view.activeShipModel)),
                                ships=safe(lambda: len([o for o in behaviour.hangarScene.objects if type(o).__name__ == 'EveShip2']))))
            blue.synchro.SleepWallclock(250)
        return dict(given=given, given2=given2, first=str(first), boardingMoment=safe(lambda: __import__('inspect').getsourcefile(type(view))),
                    ospreys=ospreys, activated=str(activated), before=before, samples=samples)
    except Exception:
        import traceback
        return {'fixtureError': traceback.format_exc()}
    finally:
        if sid:
            slash.SlashCmd('/tr me %d' % station)
            wait_for(lambda: session.stationid == station)
            slash.SlashCmd('/upwell remove %d' % sid)

result = measure()
