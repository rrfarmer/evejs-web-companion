"""Dock a GM-given Osprey at a seeded Astrahus and read the hangar scene's post-process (hangarView ConfigureVFXMultiEffect binds the VFX PostProcess to activeHangarScene.postprocess): its depthOfField's type and attributes each second, and the gfx settings that name post-processing, depth of field, shaders or quality."""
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
        seeded = str(slash.SlashCmd('/upwell seed astrahus CodexDof14449'))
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
        view = views.GetView('hangar')
        def attrs(o):
            out = {}
            for k in dir(o):
                if k.startswith('_') or k[0].isupper():
                    continue
                v = safe(lambda: getattr(o, k))
                if callable(v):
                    continue
                out[k] = vec(v) if vec(v) is not None else repr(v)[:80]
            return out
        pp = safe(lambda: view.activeHangarScene.postprocess)
        static = dict(ppType=type(pp).__name__, pp=safe(lambda: attrs(pp)), dofType=safe(lambda: type(pp.depthOfField).__name__))
        try:
            import evegraphics.settings as gfxsettings
            static['gfx'] = dict((k, safe(lambda: gfxsettings.Get(getattr(gfxsettings, k)))) for k in dir(gfxsettings) if k.startswith('GFX_') and any(w in k for w in ('POST', 'DOF', 'DEPTH', 'SHADER', 'QUALITY')))
        except Exception as exc:
            static['gfx'] = 'error: %s' % exc
        samples = []
        schedule = [0.9] * 3 + [0.0] * 8 + [0.3] * 5 + [0.9] * 6
        for zf in schedule:
            cam = sm.GetService('sceneManager').GetActiveCamera()
            safe(lambda: setattr(cam, 'zoomFactor', zf))
            dof = safe(lambda: view.activeHangarScene.postprocess.depthOfField)
            ship = view.activeShipModel
            samples.append(dict(zf=zf, camZoom=safe(lambda: vec(cam.zoomFactor)), dist=safe(lambda: vec(geo2.Vec3Distance(cam.eyePosition, ship.worldPosition))), radius=safe(lambda: vec(ship.boundingSphereRadius)), fd=safe(lambda: vec(dof.focalDistance)), fl=safe(lambda: vec(dof.focalLength)), scale=safe(lambda: vec(dof.scale))))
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
