"""Dock an Astrahus holding an Osprey and read its medium docks as the client builds them: each dock's dockfx
'.shipDockingPosition.', relativeMEExitPoint and the docked ship's multi-effect translation (Ship_Translate_dynamic) and
translation curves (ModularHangarShipBehaviour.populateDocksWithInventoryShips: the hangar's other ships, docked 1)."""
import blue
import re

def wait_for(predicate, tries=300, ms=100):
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

def dock_row(dock):
    child = dock.childObject
    me = dock.dockMultiEffect
    cs = safe(lambda: me.curveSets.FindByName('docking_cs')) if me is not None else None
    ship = safe(lambda: me.parameters.FindByName('docking_ship').object) if me is not None else None
    return dict(
        translation=vec(dock.translation), rotation=vec(dock.rotation), child=getattr(child, 'name', None),
        relativeMEExitPoint=vec(getattr(dock, 'relativeMEExitPoint', None)),
        objects=safe(lambda: [o.name for o in child.objects]),
        shipDockingPosition=safe(lambda: vec(child.objects[1].objects.FindByName('.shipDockingPosition.').translation)),
        dockedShipItemID=getattr(dock, 'dockedShipItemID', None), isPlayer=bool(getattr(dock, 'isPlayer', False)),
        hasME=me is not None, setTime=safe(lambda: vec(cs.scaledTime)) if cs is not None and not isinstance(cs, str) else None,
        T=safe(lambda: vec(cs.curves.FindByName('Ship_Translate_dynamic').currentValue)) if cs is not None and not isinstance(cs, str) else None,
        shipCurves=safe(lambda: [vec(c.currentValue) for c in ship.translationCurve.curves]) if ship is not None and not isinstance(ship, str) else None)

def measure():
    station = session.stationid
    slash = sm.RemoteSvc('slash')
    views = sm.GetService('viewState')
    sid = None
    try:
        seeded = str(slash.SlashCmd('/upwell seed astrahus CodexMediumDock14399b'))
        match = re.search(r'(?<!\d)\d{10,}(?!\d)', seeded)
        if match is None:
            return {'fixtureError': seeded}
        sid = long(match.group(0))
        slash.SlashCmd('/tr me %d' % sid)
        if not wait_for(lambda: session.structureid == sid and views.IsPrimaryViewActive('hangar'), tries=600):
            return {'fixtureError': 'No docked hangar'}
        given = str(slash.SlashCmd('/ship Osprey'))
        blue.synchro.SleepWallclock(2000)
        slash.SlashCmd('/tr me %d' % station)
        if not wait_for(lambda: session.stationid == station, tries=600):
            return {'fixtureError': 'No return to the station', 'given': given}
        blue.synchro.SleepWallclock(3000)
        slash.SlashCmd('/tr me %d' % sid)
        if not wait_for(lambda: session.structureid == sid and views.IsPrimaryViewActive('hangar'), tries=600):
            return {'fixtureError': 'No second docked hangar', 'given': given}
        found = wait_for(lambda: views.GetView('hangar').shipBehaviour.playerDock is not None and views.GetView('hangar').shipBehaviour.playerDock.dockMultiEffect is not None, tries=900, ms=50)
        view = views.GetView('hangar')
        snaps = []
        start = blue.os.GetWallclockTime()
        for _ in xrange(18):
            behaviour = view.shipBehaviour
            snaps.append(dict(ms=(blue.os.GetWallclockTime() - start) / 10000,
                              bigDocks=safe(lambda: [dock_row(d) for d in behaviour.bigDocks if getattr(d, 'dockMultiEffect', None) is not None or getattr(d, 'dockedShipItemID', 0)]),
                              smallWithME=safe(lambda: len([d for d in behaviour.smallDocks if getattr(d, 'dockMultiEffect', None) is not None]))))
            blue.synchro.SleepWallclock(1000)
        return dict(given=given, found=found, shipType=view.GetActiveShipTypeID(), snaps=snaps)
    except Exception:
        import traceback
        return {'fixtureError': traceback.format_exc()}
    finally:
        if sid:
            slash.SlashCmd('/tr me %d' % station)
            wait_for(lambda: session.stationid == station)
            slash.SlashCmd('/upwell remove %d' % sid)

result = measure()
