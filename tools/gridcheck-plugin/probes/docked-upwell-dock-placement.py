"""Dock an Astrahus and read where the client puts the active ship: its docks, the placement offset, and the ship's
world position sampled through the docking motion (ModularHangarShipBehaviour.PlaceShip)."""
import blue
import re

def wait_for(predicate, tries=80):
    for _ in xrange(tries):
        if predicate():
            return True
        blue.synchro.SleepWallclock(250)
    return False

def vec(value):
    try:
        return [round(float(x), 2) for x in value]
    except Exception:
        return None

def ship_position(model):
    for name in ('worldPosition', 'modelWorldPosition'):
        value = getattr(model, name, None)
        if value is not None:
            return vec(value)
    curve = getattr(model, 'translationCurve', None)
    return vec(getattr(curve, 'currentValue', None) or getattr(curve, 'value', None)) if curve is not None else None

def docks_of(docks):
    out = []
    for dock in docks:
        child = getattr(dock, 'childObject', None)
        hull = child.objects.FindByName('Hull') if child is not None else None
        out.append(dict(translation=vec(dock.translation), rotation=vec(dock.rotation), isPlayer=bool(getattr(dock, 'isPlayer', False)),
                        child=getattr(child, 'name', None), hull=vec(hull.translation) if hull is not None else None,
                        exitPoint=vec(getattr(dock, 'exitPoint', None)), hallwayPoint=vec(getattr(dock, 'hallwayPoint', None)),
                        cameraExitPoint=vec(getattr(dock, 'cameraExitPoint', None))))
    return out

def measure():
    station = session.stationid
    slash = sm.RemoteSvc('slash')
    views = sm.GetService('viewState')
    sid = None
    try:
        seeded = str(slash.SlashCmd('/upwell seed astrahus CodexDockPlacement13921'))
        match = re.search(r'(?<!\d)\d{10,}(?!\d)', seeded)
        if match is None:
            return {'fixtureError': seeded}
        sid = long(match.group(0))
        slash.SlashCmd('/tr me %d' % sid)
        if not wait_for(lambda: session.structureid == sid and views.IsPrimaryViewActive('hangar')):
            return {'fixtureError': 'No docked hangar'}
        view = views.GetView('hangar')
        if not wait_for(lambda: getattr(view, 'activeHangarModel', None) and getattr(view, 'activeShipModel', None)):
            return {'fixtureError': 'No loaded hangar or active ship'}
        samples = []
        start = blue.os.GetWallclockTime()
        for _ in xrange(40):
            model = view.activeShipModel
            samples.append(dict(ms=(blue.os.GetWallclockTime() - start) / 10000, pos=ship_position(model) if model else None))
            blue.synchro.SleepWallclock(250)
        behaviour = view.shipBehaviour
        model = view.activeShipModel
        typeID = view.GetActiveShipTypeID()
        bb = model.GetLocalBoundingBox() if model is not None else None
        display = model.locatorSets.FindByName('display_offset') if model is not None else None
        return dict(shipType=typeID, behaviour=behaviour.__class__.__name__,
                    smallDocks=docks_of(getattr(behaviour, 'smallDocks', [])), bigDocks=docks_of(getattr(behaviour, 'bigDocks', [])),
                    playerDock=docks_of([behaviour.playerDock])[0] if getattr(behaviour, 'playerDock', None) is not None else None,
                    shipOffset=vec(behaviour.GetShipOffset(model, typeID)), localBoundingBox=[vec(bb[0]), vec(bb[1])] if bb else None,
                    displayOffset=vec(display.locators[0][0]) if display is not None and len(display.locators) == 1 else None,
                    finalPosition=ship_position(model), samples=samples)
    except Exception as exc:
        import traceback
        return {'fixtureError': traceback.format_exc()}
    finally:
        if sid:
            slash.SlashCmd('/tr me %d' % station)
            wait_for(lambda: session.stationid == station)
            slash.SlashCmd('/upwell remove %d' % sid)

result = measure()
