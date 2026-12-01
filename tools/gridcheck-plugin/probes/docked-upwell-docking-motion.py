"""Dock an Astrahus and read the docking motion as the client drives it (ModularHangarShipBehaviour.PlaceShip): the player
dock's container objects (docking_dock.objects[1] and its '.shipDockingPosition.'), relativeMEExitPoint, and the dock
multi-effect's docking_cs curves (exit_point, the translation's X / Y / Z inputs, Ship_Translate_dynamic,
Ship_Rotate_Dynamic) with the ship's translation curves, sampled through the docking."""
import blue
import re

def wait_for(predicate, tries=200, ms=100):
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

def objects_of(obj, depth=0):
    out = []
    for o in getattr(obj, 'objects', None) or []:
        entry = dict(name=getattr(o, 'name', None), type=type(o).__name__, translation=vec(getattr(o, 'translation', None)))
        if depth < 2 and getattr(o, 'objects', None) is not None:
            entry['objects'] = objects_of(o, depth + 1)
        out.append(entry)
    return out

def curve(cs, name):
    return cs.curves.FindByName(name) if cs is not None else None

def inputs_of(c):
    out = {}
    for i in getattr(c, 'inputs', None) or []:
        out[i.name] = dict(type=type(i).__name__, value=vec(getattr(i, 'value', None)), current=vec(getattr(i, 'currentValue', None)),
                           input1=vec(getattr(i, 'input1', None)), input2=vec(getattr(i, 'input2', None)),
                           input3=vec(getattr(i, 'input3', None)), input4=vec(getattr(i, 'input4', None)))
    return out

def measure():
    station = session.stationid
    slash = sm.RemoteSvc('slash')
    views = sm.GetService('viewState')
    sid = None
    try:
        seeded = str(slash.SlashCmd('/upwell seed astrahus CodexDockingMotion14394'))
        match = re.search(r'(?<!\d)\d{10,}(?!\d)', seeded)
        if match is None:
            return {'fixtureError': seeded}
        sid = long(match.group(0))
        slash.SlashCmd('/tr me %d' % sid)
        if not wait_for(lambda: session.structureid == sid and views.IsPrimaryViewActive('hangar'), tries=600):
            return {'fixtureError': 'No docked hangar'}
        view = views.GetView('hangar')
        if not wait_for(lambda: view.shipBehaviour.playerDock is not None and view.shipBehaviour.playerDock.dockMultiEffect is not None, tries=600):
            return {'fixtureError': 'No player dock multi-effect'}
        behaviour = view.shipBehaviour
        dock = behaviour.playerDock
        me = dock.dockMultiEffect
        cs = me.curveSets.FindByName('docking_cs')
        translate = curve(cs, 'Ship_Translate_dynamic')
        rotate = curve(cs, 'Ship_Rotate_Dynamic')
        child = dock.childObject
        static = dict(
            dockTranslation=vec(dock.translation), dockRotation=vec(dock.rotation),
            relativeMEExitPoint=vec(getattr(dock, 'relativeMEExitPoint', None)), exitPoint=vec(getattr(dock, 'exitPoint', None)),
            child=getattr(child, 'name', None), childType=type(child).__name__ if child is not None else None,
            childObjects=safe(lambda: objects_of(child)),
            shipDockingPosition=safe(lambda: vec(child.objects[1].objects.FindByName('.shipDockingPosition.').translation)),
            meParameters=safe(lambda: [(p.name, type(p.object).__name__ if p.object is not None else None) for p in me.parameters]),
            meBindings=safe(lambda: [(b.name, b.sourceObject is not None, b.destinationObject is not None) for b in me.bindings]))
        samples = []
        start = blue.os.GetWallclockTime()
        for _ in xrange(76):
            model = view.activeShipModel
            row = dict(ms=(blue.os.GetWallclockTime() - start) / 10000,
                       scaledTime=safe(lambda: vec(cs.scaledTime)),
                       exit_point=safe(lambda: vec(curve(cs, 'exit_point').value)),
                       T=safe(lambda: vec(translate.currentValue)), R=safe(lambda: vec(rotate.currentValue)),
                       inputs=safe(lambda: dict((k, inputs_of(translate.inputs.FindByName(k))) for k in ('X', 'Y', 'Z'))) if len(samples) in (0, 8, 40) else None,
                       XYZ=safe(lambda: [dict(i1=vec(translate.inputs.FindByName(k).input1), i2=vec(translate.inputs.FindByName(k).input2), i3=vec(translate.inputs.FindByName(k).input3), i4=vec(translate.inputs.FindByName(k).input4), cur=vec(translate.inputs.FindByName(k).currentValue)) for k in ('X', 'Y', 'Z')]),
                       shipCurves=safe(lambda: [vec(c.currentValue) for c in model.translationCurve.curves]) if model is not None else None,
                       ship=safe(lambda: vec(model.worldPosition)) if model is not None else None)
            samples.append(row)
            blue.synchro.SleepWallclock(250)
        model = view.activeShipModel
        return dict(shipType=view.GetActiveShipTypeID(), radius=safe(lambda: vec(model.GetBoundingSphereRadius())),
                    shapeEllipsoidRadius=safe(lambda: vec(model.shapeEllipsoidRadius)), shapeEllipsoidCenter=safe(lambda: vec(model.shapeEllipsoidCenter)),
                    static=static, samples=samples)
    except Exception:
        import traceback
        return {'fixtureError': traceback.format_exc()}
    finally:
        if sid:
            slash.SlashCmd('/tr me %d' % station)
            wait_for(lambda: session.stationid == station)
            slash.SlashCmd('/upwell remove %d' % sid)

result = measure()
