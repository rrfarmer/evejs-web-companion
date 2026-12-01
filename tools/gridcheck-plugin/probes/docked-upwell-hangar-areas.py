"""Arrive at a seeded Astrahus (in the pilot's present hull) and read the hangar model (hangarView.activeHangarModel):
its DNA, its mesh's areas (name, index, effect file, vector parameters and texture resource paths) and the same for
its first layout containers' meshes (the hangar's parts)."""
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
        return [round(float(x), 4) for x in value]
    except Exception:
        try:
            return round(float(value), 4)
        except Exception:
            return None

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def effect_of(effect):
    params = {}
    for p in getattr(effect, 'parameters', None) or []:
        v = getattr(p, 'value', None)
        if v is not None:
            params[p.name] = vec(v)
    textures = {}
    for r in getattr(effect, 'resources', None) or []:
        textures[r.name] = getattr(r, 'resourcePath', None)
    return dict(file=getattr(effect, 'effectFilePath', None), params=params, textures=textures)

def areas_of(mesh, kinds=('opaqueAreas', 'decalAreas', 'transparentAreas', 'additiveAreas')):
    out = {}
    for kind in kinds:
        rows = []
        for a in getattr(mesh, kind, None) or []:
            rows.append(dict(name=a.name, index=a.index, count=a.count, effect=safe(lambda: effect_of(a.effect))))
        if rows:
            out[kind] = rows
    return out

def measure():
    station = session.stationid
    slash = sm.RemoteSvc('slash')
    views = sm.GetService('viewState')
    sid = None
    try:
        seeded = str(slash.SlashCmd('/upwell seed astrahus CodexHangarAreas14430'))
        match = re.search(r'(?<!\d)\d{10,}(?!\d)', seeded)
        if match is None:
            return {'fixtureError': seeded}
        sid = long(match.group(0))
        onlined = str(slash.SlashCmd('/upwell state %d shield_vulnerable' % sid))
        slash.SlashCmd('/tr me %d' % sid)
        if not wait_for(lambda: session.structureid == sid and views.GetView('hangar').shipBehaviour.playerDock.dockMultiEffect is not None and views.GetView('hangar').activeHangarModel is not None, tries=900, ms=50):
            return {'fixtureError': 'No hangar model'}
        blue.synchro.SleepWallclock(4000)
        view = views.GetView('hangar')
        hm = view.activeHangarModel
        res = dict(dna=safe(lambda: str(hm.dna)), type=type(hm).__name__, shipType=safe(lambda: view.GetActiveShipTypeID()),
                   meshGeometry=safe(lambda: hm.mesh.geometryResPath), areas=safe(lambda: areas_of(hm.mesh)))
        parts = []
        for layout in [c for c in hm.effectChildren if getattr(c, 'name', '') == 'layouts']:
            for cont in layout.objects:
                if len(parts) >= 6:
                    break
                hull = safe(lambda: cont.objects.FindByName('Hull'))
                mesh = safe(lambda: hull.mesh) if not isinstance(hull, str) and hull is not None else None
                parts.append(dict(name=cont.name, geometry=safe(lambda: mesh.geometryResPath) if mesh is not None else None,
                                  areas=safe(lambda: areas_of(mesh, ('opaqueAreas',))) if mesh is not None else None))
        res['parts'] = parts
        res['containers'] = safe(lambda: sorted(set((c.name, type(c).__name__) for layout in hm.effectChildren if getattr(layout, 'name', '') == 'layouts' for c in layout.objects)))
        res['effectChildren'] = safe(lambda: [(c.name, type(c).__name__) for c in hm.effectChildren])
        def tree(o, depth):
            kids = [] if depth >= 3 else [safe(lambda c=c: tree(c, depth + 1)) for c in list(getattr(o, 'objects', None) or [])[:12]]
            return dict(name=safe(lambda: str(o.name)), type=type(o).__name__, display=safe(lambda: o.display),
                        sets=safe(lambda: [str(c.name) for c in (o.curveSets or [])]), ctrl=safe(lambda: [str(c.name) for c in (o.controllers or [])]),
                        vars=safe(lambda: dict((str(c.name) + '.' + str(v.name), vec(v.value)) for c in (o.controllers or []) for v in c.variables)) if depth == 0 else None,
                        observers=safe(lambda: [(str(ob.name), type(ob.observer).__name__ if getattr(ob, 'observer', None) is not None else None, safe(lambda: str(ob.observer.name))) for ob in (o.observers or [])]),
                        objects=kids)
        res['observers'] = safe(lambda: [(str(getattr(o, 'name', '')), type(o).__name__, str(getattr(getattr(o, 'observer', None), 'name', None)), vec(getattr(o, 'position', None) or getattr(o, 'translation', None))) for o in hm.observers])
        res['audioEmitters'] = safe(lambda: [(str(e.name), type(e).__name__) for e in sm.GetService('audio').GetActiveEmitters()][:40]) if hasattr(sm.GetService('audio'), 'GetActiveEmitters') else 'no GetActiveEmitters'
        res['onlined'] = onlined
        def machine_states(o):
            out = []
            for c in (getattr(o, 'controllers', None) or []):
                for m in (getattr(c, 'stateMachines', None) or []):
                    cur = getattr(m, 'currentState', None)
                    out.append((str(c.name), str(m.name), str(getattr(cur, 'name', cur))))
            return out
        def all_states(o, path, out, depth=0):
            st = safe(lambda: machine_states(o))
            if st and not isinstance(st, str):
                out.append((path, st, safe(lambda: dict((str(c.name) + '.' + str(v.name), vec(v.value)) for c in (o.controllers or []) for v in c.variables if str(v.name) in ('operatingState', 'upkeepState')))))
            if depth < 6:
                for k in (getattr(o, 'objects', None) or []):
                    all_states(k, path + '/' + str(getattr(k, 'name', '?')), out, depth + 1)
                for k in (getattr(o, 'effectChildren', None) or []):
                    all_states(k, path + '/' + str(getattr(k, 'name', '?')), out, depth + 1)
            return out
        res['hullStates'] = safe(lambda: machine_states(hm))
        res['states'] = safe(lambda: all_states(hm, '', []))
        res['childDetail'] = [safe(lambda c=c: tree(c, 0)) for c in list(hm.effectChildren) if getattr(c, 'name', '') != 'layouts']
        return res
    except Exception:
        import traceback
        return {'fixtureError': traceback.format_exc()}
    finally:
        if sid:
            slash.SlashCmd('/tr me %d' % station)
            wait_for(lambda: session.stationid == station)
            slash.SlashCmd('/upwell remove %d' % sid)

result = measure()
