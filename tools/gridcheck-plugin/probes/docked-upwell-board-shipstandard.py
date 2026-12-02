"""As docked-upwell-replace-ship.py (a seeded Astrahus, its small docks filled, a new Rifter boarded), sampling each 0.5 s
the boarded hull's shipStandard controller - its machines' states and IsWarping - beside its clip, activation and
multi-effect states."""
import blue
import re
import math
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
        seeded = str(slash.SlashCmd('/upwell seed astrahus CodexReplace14462'))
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
        blue.synchro.SleepWallclock(12000)
        # fill the small docks: twelve Rifters, then leave and dock again so populateDocksWithInventoryShips stands them in
        for _ in xrange(12):
            slash.SlashCmd('/ship Rifter')
            blue.synchro.SleepWallclock(1500)
        slash.SlashCmd('/tr me %d' % station)
        wait_for(lambda: session.stationid == station, tries=900)
        blue.synchro.SleepWallclock(3000)
        slash.SlashCmd('/tr me %d' % sid)
        if not wait_for(lambda: session.structureid == sid and views.GetView('hangar').shipBehaviour.playerDock.dockMultiEffect is not None, tries=900, ms=50):
            return {'fixtureError': 'No dock after the second docking'}
        blue.synchro.SleepWallclock(15000)
        # the first fresh Rifter takes the small dock populate kept free; board it, then the next one has none empty
        slash.SlashCmd('/ship Rifter')
        blue.synchro.SleepWallclock(3000)
        sinv0 = sm.GetService('invCache').GetInventoryFromId(sid)
        first = safe(lambda: max(i.itemID for i in sinv0.List(const.flagHangar) if i.typeID == 587))
        firstBoard = safe(lambda: str(sm.GetService('structureDocking').ActivateShip(first)))
        blue.synchro.SleepWallclock(15000)
        attempts = []
        attempts_info = {}
        for attempt in xrange(6):
            b = views.GetView('hangar').shipBehaviour
            before = {}
            for d in list(b.smallDocks or []):
                before[id(d)] = (d.dockedShipItemID, d.dockedShip, d.dockMultiEffect)
            slash.SlashCmd('/ship Rifter')
            blue.synchro.SleepWallclock(3000)
            sinv = sm.GetService('invCache').GetInventoryFromId(sid)
            newest = safe(lambda: max(i.itemID for i in sinv.List(const.flagHangar) if i.typeID == 587))
            oldPD = b.playerDock
            cam0 = sm.GetService('sceneManager').GetActiveCamera()
            eye0 = safe(lambda: tuple(cam0.eyePosition))
            at0 = safe(lambda: tuple(cam0.atPosition))
            safe(lambda: sm.GetService('structureDocking').ActivateShip(newest))
            samples = []
            t0 = blue.os.GetWallclockTime()
            old = None
            stayed = False
            for _ in xrange(120):
                b = views.GetView('hangar').shipBehaviour
                if old is None:
                    pd = b.playerDock
                    prior = before.get(id(pd)) if pd is not None else None
                    if prior is not None and prior[1] is not None and prior[0] != newest and pd.dockedShipItemID == newest:
                        old = prior
                scene = b.hangarScene
                entry = dict(ms=(blue.os.GetWallclockTime() - t0) / 10000)
                nd = b.playerDock
                if nd is not None and nd.dockedShipItemID == newest:
                    nship, nme = nd.dockedShip, nd.dockMultiEffect
                    entry['newClip'] = safe(lambda: vec(nship.clipSphereFactor))
                    entry['newAct'] = safe(lambda: vec(nship.activationStrength))
                    entry['newMe'] = safe(lambda: dict((v.name, vec(v.value)) for c in nme.controllers for v in c.variables if v.name in ('materialize', '_previousState', '_animationProgress', 'materializeDelay', 'docked'))) if nme is not None else None
                    entry['newPos'] = safe(lambda: vec(nship.worldPosition))
                    def std(ship):
                        out = {}
                        for c in (getattr(ship, 'controllers', None) or []):
                            c = getattr(c, 'controller', None) or c
                            if str(getattr(c, 'name', '')) != 'shipStandard':
                                continue
                            out['state'] = [str(getattr(m.currentState, 'name', None)) for m in c.stateMachines]
                            out['IsWarping'] = [vec(v.value) for v in c.variables if str(v.name) == 'IsWarping']
                            out['vars'] = dict((str(v.name), vec(v.value)) for v in c.variables)
                        return out
                    entry['newStd'] = safe(lambda: std(nship))
                    def anim(ship):
                        au = getattr(ship, 'animationUpdater', None)
                        if au is None:
                            return None
                        res = getattr(au, 'grannyRes', None)
                        out = dict(type=type(au).__name__, enabled=safe(lambda: bool(au.animationEnabled)), res=type(res).__name__ if res is not None else None)
                        if res is not None:
                            for k in ('isGood', 'isLoading', 'isPrepared', 'isPurged', 'loaded'):
                                if hasattr(res, k):
                                    out[k] = safe(lambda: bool(getattr(res, k)))
                        out['names'] = safe(lambda: len(au.GetAnimationNames()))
                        return out
                    entry['newAnim'] = safe(lambda: anim(nship))
                    # the one layer read Python has: each mask's layer weight
                    entry['newWeight'] = safe(lambda: dict((m or 'base', vec(nship.animationUpdater.GetLayerWeight(m or None))) for m in ('', 'TrackMask_Layer1')))
                    if 'curveSets' not in attempts_info:
                        def sets(o, depth):
                            out = []
                            for cs in (getattr(o, 'curveSets', None) or []):
                                out.append(dict(owner=str(getattr(o, 'name', ''))[:40], name=str(cs.name), playing=safe(lambda: bool(cs.isPlaying)), ranges=safe(lambda: [(str(r.name), vec(r.startTime), vec(r.endTime)) for r in cs.ranges])))
                            if depth < 2:
                                for path in ('children', 'effectChildren'):
                                    for ch in (getattr(o, path, None) or []):
                                        out.extend(sets(ch, depth + 1))
                            return out
                        attempts_info['curveSets'] = safe(lambda: sets(nship, 0))
                    entry['newDisplay'] = safe(lambda: bool(nship.display))
                    def geo(ship):
                        g = getattr(getattr(ship, 'mesh', None), 'geometry', None)
                        if g is None:
                            return None
                        out = dict(meshes=safe(lambda: g.meshCount), anims=safe(lambda: g.animationCount))
                        for k in ('isGood', 'isLoading', 'isPrepared', 'isPurged'):
                            if hasattr(g, k):
                                out[k] = safe(lambda: bool(getattr(g, k)))
                        return out
                    entry['newGeo'] = safe(lambda: geo(nship))
                    def dockmesh(dock):
                        out = {}
                        for c in (getattr(dock.childObject, 'controllers', None) or []):
                            c = getattr(c, 'controller', None) or c
                            for m in (getattr(c, 'stateMachines', None) or []):
                                if str(m.name) in ('docking', 'HatchCTRL', 'ChargeCTRL', 'charging'):
                                    out[str(m.name)] = str(getattr(m.currentState, 'name', None))
                        return out
                    entry['newDockMesh'] = safe(lambda: dockmesh(nd))
                    entry['newDocking'] = safe(lambda: [str(getattr(m.currentState, 'name', None)) for c in nme.controllers for m in c.stateMachines if str(m.name) in ('docking', 'dockingDock')]) if nme is not None else None
                    entry['newMat'] = safe(lambda: [str(getattr(m.currentState, 'name', None)) for c in nme.controllers for m in c.stateMachines if 'ateriali' in str(m.name)]) if nme is not None else None
                if old is not None:
                    ship, me = old[1], old[2]
                    entry['oldItem'] = old[0]
                    entry['shipInScene'] = safe(lambda: ship in scene.objects)
                    entry['meInScene'] = safe(lambda: me in scene.objects) if me is not None else None
                    entry['clip'] = safe(lambda: vec(ship.clipSphereFactor))
                    entry['act'] = safe(lambda: vec(ship.activationStrength))
                    entry['me'] = safe(lambda: dict((v.name, vec(v.value)) for c in me.controllers for v in c.variables if v.name in ('materialize', '_previousState', '_animationProgress', 'materializeDelay'))) if me is not None else None
                    entry['mat'] = safe(lambda: [(str(m.name), str(getattr(m.currentState, 'name', None))) for c in me.controllers for m in c.stateMachines if 'ateriali' in str(m.name)]) if me is not None else None
                    if entry['shipInScene'] is True and len(samples) >= 3:
                        stayed = True
                # the old player dock (the one that held the ship before the board): its Dock_Mesh_CTRL machines and
                # isActivePlayerDock / isDocked, and its own dock object state, beside the new dock's
                MASKS = ('', 'TrackMask_Hangar', 'LiftMask', 'TrackMask_Repair', 'TrackMask_Charging', 'TrackMask_Radar', 'TrackMask_Hatch')
                def dockanim(dock):
                    # the dock's animation updater (on its child object or a mesh below): each layer's remaining time, as
                    # IsAnimationPlaying reads it (GetAnimationRemainingTime(mask) > 0)
                    found = []
                    def look(o, depth):
                        au = getattr(o, 'animationUpdater', None)
                        if au is not None:
                            found.append(au)
                        if depth < 3:
                            for path in ('objects', 'children', 'effectChildren'):
                                for c in (getattr(o, path, None) or []):
                                    look(c, depth + 1)
                    look(dock.childObject, 0)
                    if not found:
                        return None
                    au = found[0]
                    out = {'type': type(au).__name__}
                    # (its Python face, once: what it offers to read a layer's animation)
                    if not samples:
                        out['dir'] = [k for k in dir(au) if not k.startswith('__')]
                        res = getattr(au, 'grannyRes', None)
                        out['resDir'] = [k for k in dir(res) if not k.startswith('__')] if res is not None else None
                    for name in ('GetAnimationRemainingTime', 'GetRemainingTime', 'GetLayerAnimationName', 'GetCurrentAnimation', 'GetAnimationTime'):
                        fn = getattr(au, name, None)
                        if fn is None:
                            continue
                        for mask in MASKS:
                            out[name + ':' + (mask or 'base')] = safe(lambda: vec(fn(mask)))
                    return out
                def dockvars(dock):
                    out = {}
                    for c in (getattr(dock.childObject, 'controllers', None) or []):
                        c = getattr(c, 'controller', None) or c
                        for m in (getattr(c, 'stateMachines', None) or []):
                            if str(m.name) in ('docking', 'HatchCTRL', 'ChargeCTRL', 'charging', 'spinCounterReset_on_inactiveDock', 'doors', 'radar', 'repair'):
                                out[str(m.name)] = str(getattr(m.currentState, 'name', None))
                        for v in (getattr(c, 'variables', None) or []):
                            if str(v.name) in ('isActivePlayerDock', 'isDocked'):
                                out[str(v.name)] = vec(v.value)
                    return out
                def dockobj(dock):
                    out = {}
                    for k in dir(dock):
                        if k.startswith('__') or not ('ctive' in k or 'ock' in k.lower() or k in ('state', 'dockedShipItemID')):
                            continue
                        v = getattr(dock, k)
                        if callable(v):
                            continue
                        out[k] = v if isinstance(v, (int, long, float, bool)) or v is None else str(v)[:60]
                    return out
                if oldPD is not None:
                    entry['oldDock'] = safe(lambda: dockvars(oldPD))
                    entry['oldAnim'] = safe(lambda: dockanim(oldPD))
                    entry['oldDockObj'] = safe(lambda: dockobj(oldPD))
                if nd is not None:
                    entry['newDock'] = safe(lambda: dockvars(nd))
                    entry['newDockAnim'] = safe(lambda: dockanim(nd))
                    entry['newIsOld'] = nd is oldPD
                samples.append(entry)
                blue.synchro.SleepWallclock(250)
            def geometry():
                nd = views.GetView('hangar').shipBehaviour.playerDock
                exitDist = geo2.Vec3Distance(oldPD.cameraExitPoint, nd.cameraExitPoint)
                look = geo2.Vec3Normalize(geo2.Vec3Subtract(at0, eye0))
                to = geo2.Vec3Normalize(geo2.Vec3Subtract(nd.translation, eye0))
                angle = math.degrees(math.acos(max(-1.0, min(1.0, geo2.Vec3Dot(look, to)))))
                return dict(exitDist=vec(exitDist), angle=vec(angle), sameDock=nd is oldPD)
            attempts.append(dict(newest=newest, stayed=stayed, geometry=safe(geometry), samples=samples))
            if not stayed:
                break
        return dict(first=first, firstBoard=firstBoard, attempts=attempts, info=attempts_info)
    except Exception:
        import traceback
        return {'fixtureError': traceback.format_exc()}
    finally:
        if sid:
            slash.SlashCmd('/tr me %d' % station)
            wait_for(lambda: session.stationid == station)
            slash.SlashCmd('/upwell remove %d' % sid)

result = measure()
