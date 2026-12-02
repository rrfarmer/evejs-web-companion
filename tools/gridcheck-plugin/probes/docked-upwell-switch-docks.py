"""Board a GM-given Osprey in the NPC station's hangar, arrive at a seeded Astrahus (a medium dock's docking) and read the
player dock's childObject (CreateDocks' GetClosestDockObject: its name, type, objects, its dockfx's upkeepState_cs
MF_upkeepCurve and DockObjectState variables), the camera's eye / at, the ship's position and the docker_lightRig's
cameraRotation, brightnessByRotation and LightRigBrightness through the docking."""
import blue
import re
import geo2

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
        seeded = str(slash.SlashCmd('/upwell seed astrahus CodexSwitchDocks14452'))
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
        blue.synchro.SleepWallclock(18000)
        old = views.GetView('hangar').shipBehaviour.playerDock
        given = str(slash.SlashCmd('/ship Rifter'))
        blue.synchro.SleepWallclock(3000)
        sinv = sm.GetService('invCache').GetInventoryFromId(sid)
        rifters = safe(lambda: [i.itemID for i in sinv.List(const.flagHangar) if i.typeID == 587])
        if not isinstance(rifters, list) or not rifters:
            return {'fixtureError': 'No Rifter', 'given': given}
        activated = safe(lambda: str(sm.GetService('structureDocking').ActivateShip(rifters[-1])))
        def ship_state(ship):
            if ship is None:
                return None
            owners = [ship] + list(getattr(ship, 'effectChildren', None) or [])
            for o in list(owners[1:]):
                owners += list(getattr(o, 'objects', None) or [])
            out = {}
            for o in owners:
                for c in getattr(o, 'controllers', None) or []:
                    for v in c.variables:
                        if v.name in ('isDocked', 'isActivePlayerDock', 'inHangar'):
                            out[str(c.name) + '.' + str(v.name)] = vec(v.value)
                    for m in c.stateMachines:
                        out[str(c.name) + '/' + str(m.name)] = str(getattr(m.currentState, 'name', None))
            return out
        def dock_state(d):
            if d is None:
                return None
            fxo = find_dockfx(d.childObject)
            return dict(vars=safe(lambda: dict((k, v) for k, v in variables(d.childObject).items() if k.split('.')[-1] in ('isDocked', 'docked', 'isActivePlayerDock'))),
                        fx=safe(lambda: [(str(m.name), str(getattr(m.currentState, 'name', None))) for c in fxo.controllers for m in c.stateMachines if str(m.name) in ('docking', 'activePlayerDock', 'arrowArrival', 'arrowDeparture')]),
                        mesh=safe(lambda: [(str(m.name), str(getattr(m.currentState, 'name', None))) for c in d.childObject.controllers for m in c.stateMachines if str(m.name) in ('docking', 'doors', 'hatch', 'charging', 'ChargeCTRL', 'HatchCTRL', 'doorBob', 'spinCounterReset_on_inactiveDock', 'FirstShipBoarding', 'repair', 'radar', 'operatingState', 'UpkeepState', 'doorBob_wear', 'doorBobSpecialTriggering')]),
                        ship=safe(lambda: ship_state(d.dockedShip)),
                        me=safe(lambda: dict((v.name, vec(v.value)) for c in d.dockMultiEffect.controllers for v in c.variables if v.name in ('materialize', 'docked', '_previousState'))) if d.dockMultiEffect is not None else None)
        samples = []
        t0 = blue.os.GetWallclockTime()
        for _ in xrange(44):
            b = views.GetView('hangar').shipBehaviour
            new = b.playerDock
            samples.append(dict(ms=(blue.os.GetWallclockTime() - t0) / 10000, ship=safe(lambda: views.GetView('hangar').GetActiveShipTypeID()),
                                same=new is old, cam=safe(lambda: dict(zf=vec(sm.GetService('sceneManager').GetActiveCamera().zoomFactor), dist=vec(geo2.Vec3Distance(sm.GetService('sceneManager').GetActiveCamera().eyePosition, views.GetView('hangar').activeShipModel.worldPosition)), eye=vec(sm.GetService('sceneManager').GetActiveCamera().eyePosition), at=vec(sm.GetService('sceneManager').GetActiveCamera().atPosition), ship=vec(views.GetView('hangar').activeShipModel.worldPosition), dFP=vec(getattr(sm.GetService('sceneManager').GetActiveCamera(), 'distanceToFP', None)), changing=safe(lambda: sm.GetService('sceneManager').GetActiveCamera().GetIsChangingShip()), swapping=safe(lambda: sm.GetService('sceneManager').GetActiveCamera().changingShip), p2done=safe(lambda: sm.GetService('sceneManager').GetActiveCamera().phase2finished), minZ=vec(getattr(sm.GetService('sceneManager').GetActiveCamera(), 'minZoom', None)), maxZ=vec(getattr(sm.GetService('sceneManager').GetActiveCamera(), 'maxZoom', None)), cls=type(sm.GetService('sceneManager').GetActiveCamera()).__name__)), old=safe(lambda: dock_state(old)) if len(samples) % 20 == 0 else None, new=safe(lambda: dock_state(new)) if new is not old and len(samples) % 20 == 0 else None))
            blue.synchro.SleepWallclock(250)
        b = views.GetView('hangar').shipBehaviour
        def kids(ship):
            out = []
            for o in (getattr(ship, 'effectChildren', None) or []):
                entry = str(getattr(o, 'name', '')) + ':' + type(o).__name__
                if str(getattr(o, 'name', '')) == 'fxAttributes':
                    entry += ' ' + repr(dict((k, safe(lambda: repr(getattr(o, k))[:160])) for k in dir(o) if not k.startswith('_') and k not in ('TypeInfo',)))[:1500]
                out.append(entry)
            return out
        docks = safe(lambda: [dict(name=str(getattr(d.childObject, 'name', '')), item=d.dockedShipItemID, player=d is b.playerDock, shipType=safe(lambda: type(d.dockedShip).__name__), kids=safe(lambda: kids(d.dockedShip)), me=d.dockMultiEffect is not None, meKids=safe(lambda: [str(p.name) + ':' + str(getattr(p.object, 'name', None)) for p in d.dockMultiEffect.parameters]) if d.dockMultiEffect is not None else None) for d in list(b.smallDocks or []) + list(b.bigDocks or []) if d.dockedShip is not None])
        return dict(activated=activated, samples=samples, docks=docks)
    except Exception:
        import traceback
        return {'fixtureError': traceback.format_exc()}
    finally:
        if sid:
            slash.SlashCmd('/tr me %d' % station)
            wait_for(lambda: session.stationid == station)
            slash.SlashCmd('/upwell remove %d' % sid)

result = measure()
