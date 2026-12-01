"""Dock an Astrahus and read the docking ship's look as the docking multi-effect drives it (boosters, clip sphere,
activationStrength) with the curve sets' times from the multi-effect's first sight. Also: the docking motion as the client drives it (ModularHangarShipBehaviour.PlaceShip): the player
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
        seeded = str(slash.SlashCmd('/upwell seed astrahus CodexDockingFreeze14397'))
        match = re.search(r'(?<!\d)\d{10,}(?!\d)', seeded)
        if match is None:
            return {'fixtureError': seeded}
        sid = long(match.group(0))
        slash.SlashCmd('/tr me %d' % sid)
        if not wait_for(lambda: session.structureid == sid and views.IsPrimaryViewActive('hangar'), tries=600):
            return {'fixtureError': 'No docked hangar'}
        view = views.GetView('hangar')
        seenAt = blue.os.GetWallclockTime()
        if not wait_for(lambda: view.shipBehaviour.playerDock is not None and view.shipBehaviour.playerDock.dockMultiEffect is not None, tries=600, ms=20):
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
        static['meSeenAfterHangarMs'] = (start - seenAt) / 10000
        sets = dict((c.name, c) for c in me.curveSets)
        def cv(setName, name):
            c = sets[setName].curves.FindByName(name) if setName in sets else None
            return vec(c.currentValue) if c is not None else None
        def binding_info(b):
            out = dict(name=getattr(b, 'name', None))
            for k in ('sourceObjectPath', 'destinationObjectPath', 'sourceObjectAttribute', 'destinationObjectAttribute', 'isEnabled', 'enabled', 'isValid', 'resolved'):
                v = getattr(b, k, None)
                if v is not None:
                    out[k] = v if isinstance(v, (str, unicode, bool, int, float)) else str(v)
            for k in ('destinationObject', 'sourceObject', 'destination', 'source'):
                v = safe(lambda: getattr(b, k))
                out[k] = (type(v).__name__, id(v)) if v is not None and not isinstance(v, str) else v
            return out
        shipBindings = [b for b in me.bindings if 'docking_ship' in str(getattr(b, 'destinationObjectPath', ''))]
        static['bindingDir'] = safe(lambda: [n for n in dir(shipBindings[0]) if not n.startswith('_')]) if shipBindings else None
        for _ in xrange(40):
            active = view.activeShipModel
            bound = safe(lambda: me.parameters.FindByName('docking_ship').object)
            model = bound if bound is not None and not isinstance(bound, str) else active
            boosters = safe(lambda: model.boosters) if model is not None else None
            row = dict(ms=(blue.os.GetWallclockTime() - start) / 10000, t=safe(lambda: vec(cs.scaledTime)),
                       modelId=id(model) if model is not None else None, activeId=id(active) if active is not None else None,
                       boostersId=id(boosters) if boosters is not None and not isinstance(boosters, str) else None,
                       src=safe(lambda: dict(bright=cv('docking_cs', 'Ship_Booster_Brightness'), trail=cv('docking_cs', 'BoosterLengthAnim_from_BoundingSphereRadius'), act=cv('docking_cs', 'Ship_ActivationStrength'))),
                       ship=safe(lambda: dict(act=vec(model.activationStrength), on=vec(boosters.alwaysOn), intensity=vec(boosters.alwaysOnIntensity), trail=vec(boosters.staticTrailLength))) if model is not None else None,
                       bindings=safe(lambda: [binding_info(b) for b in shipBindings]) if len(samples) in (0, 5, 15, 30, 39) else None)
            samples.append(row)
            blue.synchro.SleepWallclock(100)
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
