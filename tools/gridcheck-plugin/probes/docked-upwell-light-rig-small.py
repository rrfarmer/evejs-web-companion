"""Arrive at an Astrahus, board a GM-given Rifter, leave and arrive again (a small dock), and read the docking ship's docker_lightRig
through the docking: its transform, every child container's lights (type, colour, brightness, radius, position), its
play_start curves, docking_cs LightRigBrightness and its docker controller's variables."""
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
        seeded = str(slash.SlashCmd('/upwell seed astrahus CodexLightRigSmall14416c'))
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
        def lights_of(o, path, out):
            for l in getattr(o, 'lights', None) or []:
                out.append(dict(path=path, type=type(l).__name__, name=getattr(l, 'name', None), color=vec(getattr(l, 'color', None)), brightness=vec(getattr(l, 'brightness', None)),
                                radius=vec(getattr(l, 'radius', None)), innerRadius=vec(getattr(l, 'innerRadius', None)), position=vec(getattr(l, 'position', None)),
                                outer=vec(getattr(l, 'outerAngle', None)), inner=vec(getattr(l, 'innerAngle', None))))
            for c in getattr(o, 'objects', None) or []:
                lights_of(c, path + '/' + str(getattr(c, 'name', '?')), out)
            return out
        def curves_of(o, setName):
            cs = o.curveSets.FindByName(setName)
            return dict((c.name, vec(getattr(c, 'currentValue', None))) for c in cs.curves)
        given = str(slash.SlashCmd('/ship Rifter'))
        blue.synchro.SleepWallclock(3000)
        inv = sm.GetService('invCache').GetInventoryFromId(sid)
        rifters = safe(lambda: [i.itemID for i in inv.List(const.flagHangar) if i.typeID == 587])
        if not isinstance(rifters, list) or not rifters:
            return {'fixtureError': 'No Rifter', 'given': given}
        boarded = safe(lambda: str(sm.GetService('structureDocking').ActivateShip(rifters[-1])))
        if not wait_for(lambda: session.shipid in rifters, tries=600):
            return {'fixtureError': 'Rifter not boarded', 'boarded': boarded, 'shipid': session.shipid, 'rifters': rifters, 'given': given}
        blue.synchro.SleepWallclock(4000)
        slash.SlashCmd('/tr me %d' % station)
        wait_for(lambda: session.stationid == station)
        blue.synchro.SleepWallclock(3000)
        slash.SlashCmd('/tr me %d' % sid)
        if not wait_for(lambda: session.structureid == sid and views.GetView('hangar').shipBehaviour.playerDock.dockMultiEffect is not None, tries=900, ms=50):
            return {'fixtureError': 'No small dock'}
        samples = []
        t0 = blue.os.GetWallclockTime()
        for _ in xrange(22):
            b = views.GetView('hangar').shipBehaviour
            me = b.playerDock.dockMultiEffect
            ship = views.GetView('hangar').activeShipModel
            rig = safe(lambda: ship.effectChildren.FindByName('docker_lightRig'))
            samples.append(dict(ms=(blue.os.GetWallclockTime() - t0) / 10000,
                                t=safe(lambda: vec(me.curveSets.FindByName('docking_cs').scaledTime)),
                                rig=safe(lambda: dict(type=type(rig).__name__, translation=vec(rig.translation), scaling=vec(rig.scaling), rotation=vec(rig.rotation), display=bool(getattr(rig, 'display', True)))),
                                worldScale=safe(lambda: vec(rig.worldTransform[0][:3])),
                                lights=safe(lambda: lights_of(rig, '', [])) if len(samples) % 3 == 0 else None,
                                play_start=safe(lambda: curves_of(rig, 'play_start')),
                                cam=safe(lambda: dict(eye=vec(sm.GetService('sceneManager').GetActiveCamera().eyePosition), at=vec(sm.GetService('sceneManager').GetActiveCamera().atPosition))),
                                shipPos=safe(lambda: vec(ship.worldPosition)),
                                camFx=safe(lambda: [(c.name, vec(f.cameraRotation), vec(f.lookAngleToObject)) for c in rig.objects for f in (getattr(c, 'fxAttributes', None) or []) if hasattr(f, 'cameraRotation')]),
                                byRot=safe(lambda: dict((k, vec(getattr(rig.curveSets.FindByName('play_start').curves.FindByName('brightnessByRotation'), k))) for k in ('input1', 'input2', 'input3', 'currentValue'))),
                                mixer=safe(lambda: dict((k, vec(getattr(rig.curveSets.FindByName('play_start').curves.FindByName('colorMixer'), k))) for k in ('color1', 'color2', 'lerpValue', 'saturation', 'brightness'))),
                                docking=safe(lambda: curves_of(rig, 'docking_cs')),
                                vars=safe(lambda: dict((v.name, vec(v.value)) for c in rig.controllers for v in c.variables))))
            blue.synchro.SleepWallclock(1000)
        static = dict(radius=safe(lambda: vec(views.GetView('hangar').activeShipModel.GetBoundingSphereRadius())), behaviour=views.GetView('hangar').shipBehaviour.__class__.__name__)
        hm = views.GetView('hangar').shipBehaviour.hangarModel
        static['hangarDna'] = safe(lambda: str(hm.dna))
        static['hangarType'] = safe(lambda: type(hm).__name__)
        static['hangarInherit'] = safe(lambda: dict((k, vec(getattr(hm.inheritProperties, k))) for k in ('Primary', 'Secondary', 'PrimaryLight', 'White', 'Orange')))
        static['dockfxInherit'] = safe(lambda: dict((k, vec(getattr(hm.effectChildren.FindByName('dockfx').inheritProperties, k))) for k in ('Primary', 'PrimaryLight')))
        static['shipInherit'] = safe(lambda: dict((k, vec(getattr(views.GetView('hangar').activeShipModel.inheritProperties, k))) for k in ('Primary', 'PrimaryLight')))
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
