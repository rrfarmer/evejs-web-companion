"""Seed a throwaway Astrahus, dock at it and describe the objects EveSOF builds for an instanced extension placement
(Instanced Hull, SharedInstancedMeshes, Instanced Meshes): type, mesh type, instance count, animation updater; then
transport back and remove the structure."""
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

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def children(o):
    out = []
    for path in ('effectChildren', 'objects', 'children'):
        out.extend(getattr(o, path, None) or [])
    return out

def describe(o):
    names = [n for n in dir(o) if not n.startswith('_')]
    out = dict(type=type(o).__name__, name=str(getattr(o, 'name', '')), attrs=[n for n in names if ('one' in n or 'nim' in n or 'esh' in n or 'keleton' in n or 'ransform' in n)][:40])
    if hasattr(o, 'GetBoneCount'):
        out['boneCount'] = safe(lambda: o.GetBoneCount())
    anim = getattr(o, 'animationUpdater', None) or getattr(o, 'animation', None)
    if anim is not None:
        out['anim'] = dict(type=type(anim).__name__, names=safe(lambda: list(anim.GetAnimationNames())[:30]), attrs=[n for n in dir(anim) if not n.startswith('_')][:60])
    mesh = getattr(o, 'mesh', None)
    if mesh is not None:
        out['mesh'] = dict(type=type(mesh).__name__, attrs=[n for n in dir(mesh) if not n.startswith('_') and ('one' in n or 'nim' in n or 'ound' in n)][:30])
    return out

def find_named(o, name, out, depth=0):
    if depth > 8 or len(out) >= 2:
        return out
    for c in children(o):
        if str(getattr(c, 'name', '')) == name:
            out.append(c)
        find_named(c, name, out, depth + 1)
    return out

def measure():
    station = session.stationid
    slash = sm.RemoteSvc('slash')
    views = sm.GetService('viewState')
    sid = None
    try:
        seeded = str(slash.SlashCmd('/upwell seed astrahus CodexInstanced14481'))
        match = re.search(r'(?<!\d)\d{10,}(?!\d)', seeded)
        if match is None:
            return {'fixtureError': seeded}
        sid = long(match.group(0))
        slash.SlashCmd('/upwell state %d shield_vulnerable' % sid)
        slash.SlashCmd('/tr me %d' % sid)
        if not wait_for(lambda: session.structureid == sid, tries=900):
            return {'fixtureError': 'not docked at %d' % sid}
        blue.synchro.SleepWallclock(25000)
        model = views.GetView('hangar').activeHangarModel
        found = {}
        for name in ('Instanced Hull', 'SharedInstancedMeshes', 'Instanced Meshes'):
            objs = find_named(model, name, [])
            found[name] = [dict(describe(o), meshType=type(getattr(o, 'mesh', None)).__name__, instances=safe(lambda: len(o.instanceTransforms)) if hasattr(o, 'instanceTransforms') else None, updater=type(getattr(o, 'animationUpdater', None)).__name__) for o in objs]
        return dict(structure=sid, model=type(model).__name__, found=found)
    except Exception:
        import traceback
        return {'fixtureError': traceback.format_exc()}
    finally:
        if sid:
            slash.SlashCmd('/tr me %d' % station)
            wait_for(lambda: session.stationid == station)
            slash.SlashCmd('/upwell remove %d' % sid)

result = measure()
