"""Dock an Astrahus, give the pilot a Naglfar (GM /allskills, /ship Naglfar) and board it: the capital hangar loads and
ModularHangarCapitalBehaviour.PlaceShip docks it with the docking multi-effect (graphic 25244, isCapital 1). Read the
effect's variables, exit_point, the translation's X / Y / Z inputs, Ship_Translate_dynamic and the ship's translation
curves by docking_cs's time, and the hangar model's objects[1] ('.shipDockingPosition.') the dock binding reads."""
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

def inputs_of(c):
    out = {}
    for i in getattr(c, 'inputs', None) or []:
        out[i.name] = dict(cur=vec(getattr(i, 'currentValue', None)), value=vec(getattr(i, 'value', None)), i1=vec(getattr(i, 'input1', None)), i2=vec(getattr(i, 'input2', None)), i3=vec(getattr(i, 'input3', None)), i4=vec(getattr(i, 'input4', None)))
    return out

def capital(views):
    b = views.GetView('hangar').shipBehaviour
    return 'Capital' in b.__class__.__name__ and getattr(b, 'dockMultiEffect', None) is not None and getattr(b, 'playerShip', None) is not None

def measure():
    station = session.stationid
    slash = sm.RemoteSvc('slash')
    views = sm.GetService('viewState')
    sid = None
    try:
        seeded = str(slash.SlashCmd('/upwell seed astrahus CodexCapitalDock14412'))
        match = re.search(r'(?<!\d)\d{10,}(?!\d)', seeded)
        if match is None:
            return {'fixtureError': seeded}
        sid = long(match.group(0))
        slash.SlashCmd('/tr me %d' % sid)
        # the pilot may already sit in a capital hull (an earlier run): its arrival is then the capital docking itself
        start = blue.os.GetWallclockTime()
        if not wait_for(lambda: session.structureid == sid and (capital(views) or views.GetView('hangar').shipBehaviour.playerDock.dockMultiEffect is not None), tries=900, ms=50):
            return {'fixtureError': 'No player dock'}
        given, hulls, activated = None, None, 'arrived in a capital hull'
        if not capital(views):
            skills = str(slash.SlashCmd('/allskills'))
            blue.synchro.SleepWallclock(3000)
            given = str(slash.SlashCmd('/ship Naglfar'))
            blue.synchro.SleepWallclock(3000)
            inv = sm.GetService('invCache').GetInventoryFromId(sid)
            hulls = safe(lambda: [i.itemID for i in inv.List(const.flagHangar) if i.typeID == 19722])
            if not isinstance(hulls, list) or not hulls:
                return {'fixtureError': 'No Naglfar', 'given': given}
            start = blue.os.GetWallclockTime()
            activated = safe(lambda: str(sm.GetService('structureDocking').ActivateShip(hulls[-1])))
            if not wait_for(lambda: capital(views), tries=900, ms=50):
                return {'fixtureError': 'No capital behaviour', 'activated': activated}
        view = views.GetView('hangar')
        b = view.shipBehaviour
        me = b.dockMultiEffect
        hangar = b.hangarModel
        static = dict(behaviour=b.__class__.__name__, shipTranslation=vec(getattr(b, 'shipTranslation', None)), shipRotation=vec(getattr(b, 'shipRotation', None)),
                      exitLocation=vec(getattr(b, 'exitLocation', None)), hangarObjects=safe(lambda: [(o.name, type(o).__name__) for o in hangar.objects][:12]),
                      shipDockingPosition=safe(lambda: vec(hangar.objects[1].objects.FindByName('.shipDockingPosition.').translation)),
                      startedAfterMs=(blue.os.GetWallclockTime() - start) / 10000)
        samples = []
        t0 = blue.os.GetWallclockTime()
        for _ in xrange(80):
            b = views.GetView('hangar').shipBehaviour
            me = b.dockMultiEffect
            cs = safe(lambda: me.curveSets.FindByName('docking_cs'))
            tr = safe(lambda: cs.curves.FindByName('Ship_Translate_dynamic'))
            ship = getattr(b, 'playerShip', None)
            samples.append(dict(ms=(blue.os.GetWallclockTime() - t0) / 10000,
                                vars=safe(lambda: dict((v.name, vec(v.value)) for c in me.controllers for v in c.variables if v.name in ('materialize', '_previousState', 'docked', 'materializeDelay', 'isCapital'))),
                                t=safe(lambda: vec(cs.scaledTime)), exit=safe(lambda: vec(cs.curves.FindByName('exit_point').value)),
                                T=safe(lambda: vec(tr.currentValue)),
                                XYZ=safe(lambda: [vec(tr.inputs.FindByName(k).input1) for k in ('X', 'Y', 'Z')]),
                                shipCurves=safe(lambda: [vec(c.currentValue) for c in ship.translationCurve.curves]) if ship is not None else None,
                                clip=safe(lambda: vec(ship.clipSphereFactor)) if ship is not None else None,
                                children=safe(lambda: [(c.name, type(c).__name__) for c in ship.effectChildren]) if ship is not None and len(samples) % 4 == 0 else None,
                                times=safe(lambda: dict((c.name, [vec(c.scaledTime), bool(c.isPlaying)]) for c in me.curveSets)),
                                terms=safe(lambda: dict((k, dict(cur=vec(tr.inputs.FindByName(k).currentValue), i1=vec(tr.inputs.FindByName(k).input1), i2=vec(tr.inputs.FindByName(k).input2), i3=vec(tr.inputs.FindByName(k).input3), i4=vec(tr.inputs.FindByName(k).input4), inputs=inputs_of(tr.inputs.FindByName(k)))) for k in ('X', 'Y', 'Z'))) if len(samples) % 4 == 0 else None))
            blue.synchro.SleepWallclock(250)
        ship = views.GetView('hangar').shipBehaviour.playerShip
        static['radius'] = safe(lambda: vec(ship.GetBoundingSphereRadius()))
        static['shapeEllipsoidRadius'] = safe(lambda: vec(ship.shapeEllipsoidRadius))
        static['shapeEllipsoidCenter'] = safe(lambda: vec(ship.shapeEllipsoidCenter))
        static['generatedRadius'] = safe(lambda: vec(ship.generatedShapeEllipsoidRadius))
        static['generatedCenter'] = safe(lambda: vec(ship.generatedShapeEllipsoidCenter))
        return dict(given=given, hulls=hulls, static=static, samples=samples)
    except Exception:
        import traceback
        return {'fixtureError': traceback.format_exc()}
    finally:
        if sid:
            slash.SlashCmd('/tr me %d' % station)
            wait_for(lambda: session.stationid == station)
            slash.SlashCmd('/upwell remove %d' % sid)

result = measure()
