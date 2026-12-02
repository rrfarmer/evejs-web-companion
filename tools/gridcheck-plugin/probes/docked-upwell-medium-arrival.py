"""Board a GM-given Osprey in the NPC station's hangar, arrive at a seeded Astrahus (a medium dock's docking) and read the
player dock's childObject (CreateDocks' GetClosestDockObject: its name, type, objects, its dockfx's upkeepState_cs
MF_upkeepCurve and DockObjectState variables), the camera's eye / at, the ship's position and the docker_lightRig's
cameraRotation, brightnessByRotation and LightRigBrightness through the docking."""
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

def names(objs):
    return [(getattr(o, 'name', None), type(o).__name__) for o in (objs or [])][:20]

def find_dockfx(child):
    for path in ('objects', 'effectChildren'):
        for o in getattr(child, path, None) or []:
            if getattr(o, 'name', '') == 'dockfx':
                return o
    return None

def curve_value(owner, setName, curveName):
    cs = owner.curveSets.FindByName(setName)
    return vec(cs.curves.FindByName(curveName).currentValue)

def variables(owner):
    return dict((c.name + '.' + v.name, vec(v.value)) for c in owner.controllers for v in c.variables)

def measure():
    station = session.stationid
    slash = sm.RemoteSvc('slash')
    views = sm.GetService('viewState')
    sid = None
    try:
        inv = sm.GetService('invCache').GetInventory(const.containerHangar)
        rifters = safe(lambda: [i.itemID for i in inv.List(const.flagHangar) if i.typeID == 620])
        boarded = 'already'
        if session.shipid not in (rifters if isinstance(rifters, list) else []):
            given = str(slash.SlashCmd('/ship Osprey'))
            blue.synchro.SleepWallclock(3000)
            items = safe(lambda: [i for i in inv.List(const.flagHangar) if i.typeID == 620])
            if not isinstance(items, list) or not items:
                return {'fixtureError': 'No Osprey in the station hangar', 'given': given}
            rifters = [i.itemID for i in items]
            boarded = safe(lambda: str(sm.GetService('station').TryActivateShip(items[-1])))
            if not wait_for(lambda: session.shipid in rifters, tries=600):
                return {'fixtureError': 'Osprey not boarded in the station', 'boarded': boarded, 'shipid': session.shipid}
            blue.synchro.SleepWallclock(3000)
        seeded = str(slash.SlashCmd('/upwell seed astrahus CodexMediumDock14433'))
        match = re.search(r'(?<!\d)\d{10,}(?!\d)', seeded)
        if match is None:
            return {'fixtureError': seeded}
        sid = long(match.group(0))
        slash.SlashCmd('/upwell state %d shield_vulnerable' % sid)
        slash.SlashCmd('/tr me %d' % sid)
        if not wait_for(lambda: session.structureid == sid and views.GetView('hangar').shipBehaviour.playerDock.dockMultiEffect is not None, tries=900, ms=50):
            return {'fixtureError': 'No medium dock', 'boarded': boarded}
        b = views.GetView('hangar').shipBehaviour
        dock = b.playerDock
        child = dock.childObject
        fx = safe(lambda: find_dockfx(child))
        static = dict(behaviour=b.__class__.__name__, boarded=boarded,
                      dock=safe(lambda: dict(translation=vec(dock.translation), rotation=vec(getattr(dock, 'rotation', None)), exitPoint=vec(getattr(dock, 'exitPoint', None)), relativeMEExitPoint=vec(getattr(dock, 'relativeMEExitPoint', None)), cameraExitPoint=vec(getattr(dock, 'cameraExitPoint', None)))),
                      child=safe(lambda: dict(name=child.name, type=type(child).__name__, translation=vec(getattr(child, 'translation', None)),
                                              objects=names(getattr(child, 'objects', None)), effectChildren=names(getattr(child, 'effectChildren', None)),
                                              curveSets=[c.name for c in getattr(child, 'curveSets', None) or []], variables=variables(child))),
                      dockfx=safe(lambda: dict(type=type(fx).__name__, curveSets=[c.name for c in fx.curveSets], variables=variables(fx))),
                      hangarObjects=safe(lambda: names(b.hangarModel.objects)), hangarEffectChildren=safe(lambda: names(b.hangarModel.effectChildren)))
        samples = []
        t0 = blue.os.GetWallclockTime()
        for _ in xrange(22):
            view = views.GetView('hangar')
            b = view.shipBehaviour
            me = b.playerDock.dockMultiEffect
            ship = view.activeShipModel
            rig = safe(lambda: ship.effectChildren.FindByName('docker_lightRig'))
            cam = sm.GetService('sceneManager').GetActiveCamera()
            samples.append(dict(ms=(blue.os.GetWallclockTime() - t0) / 10000,
                                t=safe(lambda: vec(me.curveSets.FindByName('docking_cs').scaledTime)),
                                cam=safe(lambda: dict(eye=vec(cam.eyePosition), at=vec(cam.atPosition))),
                                shipPos=safe(lambda: vec(ship.worldPosition)),
                                upkeep=safe(lambda: curve_value(fx, 'upkeepState_cs', 'MF_upkeepCurve')),
                                dockVars=safe(lambda: dict((k, v) for k, v in variables(b.playerDock.childObject).items() if k.split('.')[-1] in ('isDocked', 'docked', 'isActivePlayerDock', 'shipIsFlying'))),
                                fxVars2=safe(lambda: dict((k, v) for k, v in variables(fx).items() if k.split('.')[-1] in ('isDocked', 'docked', 'isActivePlayerDock'))),
                                fxStates=safe(lambda: [(str(c.name), str(m.name), str(getattr(m.currentState, 'name', None))) for c in fx.controllers for m in c.stateMachines if str(m.name) in ('docking', 'activePlayerDock', 'arrowArrival', 'armHolo')]),
                                meshStates=safe(lambda: [(str(m.name), str(getattr(m.currentState, 'name', None))) for c in b.playerDock.childObject.controllers for m in c.stateMachines if str(m.name) in ('docking', 'doors', 'hatch', 'charging')]),
                                exit=safe(lambda: vec(me.curveSets.FindByName('docking_cs').curves.FindByName('exit_point').value)),
                                T=safe(lambda: vec(me.curveSets.FindByName('docking_cs').curves.FindByName('Ship_Translate_dynamic').currentValue)),
                                XYZ=safe(lambda: dict((k, dict(cur=vec(i.currentValue), i1=vec(i.input1), i2=vec(i.input2), i3=vec(i.input3), i4=vec(i.input4))) for k in ('X', 'Y', 'Z') for i in [me.curveSets.FindByName('docking_cs').curves.FindByName('Ship_Translate_dynamic').inputs.FindByName(k)])),
                                shipCurves=safe(lambda: [vec(c.currentValue) for c in ship.translationCurve.curves]),
                                fxVars=safe(lambda: variables(fx)) if len(samples) % 4 == 0 else None,
                                camFx=safe(lambda: [(c.name, vec(f.cameraRotation)) for c in rig.objects for f in (getattr(c, 'fxAttributes', None) or []) if hasattr(f, 'cameraRotation')]),
                                byRot=safe(lambda: dict((k, vec(getattr(rig.curveSets.FindByName('play_start').curves.FindByName('brightnessByRotation'), k))) for k in ('input1', 'input2', 'currentValue'))),
                                lrb=safe(lambda: dict((k, vec(getattr(rig.curveSets.FindByName('docking_cs').curves.FindByName('LightRigBrightness'), k))) for k in ('input1', 'currentValue')))))
            blue.synchro.SleepWallclock(1000)
        return dict(static=static, samples=samples)
    except Exception:
        import traceback
        return {'fixtureError': traceback.format_exc()}
    finally:
        if sid:
            slash.SlashCmd('/tr me %d' % station)
            wait_for(lambda: session.stationid == station)
            slash.SlashCmd('/upwell remove %d' % sid)

result = measure()
