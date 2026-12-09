"""Measure the native Gunner, Marshal and Hyper jacket choices and materials on the Arnon fixture."""
from types import FunctionType

import blue
import evetypes
from eve.client.script.ui.shared.preview import PreviewCharacterWnd


def measure():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the disposable Arnon wardrobe fixture')
    character = sm.GetService('character')
    method = character.GetAvailableTypesByCategory.__func__
    ordinary = FunctionType(method.func_code, dict(method.func_globals, ROLE_CONTENT=0),
                            method.func_name, method.func_defaults, method.func_closure)
    cc = sm.GetService('cc')
    cc.ClearMyAvailabelTypeIDs()
    owned = cc.GetMyApparel()
    families = ('outer/jacketfbr01/', 'outer/jacketmfbr01/')
    registered = {row.paperdollResourceID: row for row in cfg.paperdollResources
                  if row.resPath.lower().startswith(families)}
    samples = {}
    for gender in ('female', 'male'):
        rows = ordinary(character, 'outer', gender, 8)
        samples[gender] = sorted([dict(resource=resource, typeID=typeID, name=evetypes.GetName(typeID),
                                       path=registered[resource].resPath.lower())
                                  for resource, _, typeID in rows if resource in registered],
                                 key=lambda row: row['resource'])

    window = PreviewCharacterWnd.Open(charID=session.charid)
    try:
        for _ in range(75):
            context = window.previewContainer.context
            if context and context.character and getattr(context, 'boundingBox', None):
                break
            blue.pyos.synchro.SleepWallclock(180)
        else:
            raise RuntimeError('No completed native wardrobe preview')

        fit = []
        for choice in samples['female']:
            coat = character.ApplyTypeToDoll(session.charid, choice['path'], doUpdate=False)
            context.character.Update()
            context.character.WaitForUpdate()
            manager = context.character.doll.buildDataManager
            visible = [modifier.respath for modifier in manager.GetModifiersAsList() if modifier.weight > 0
                       and modifier.respath.startswith(('outer/', 'topmiddle/', 'bottomouter/', 'feet/'))]
            fit.append(dict(resource=choice['resource'], coat=coat.respath, meshes=len(coat.meshes),
                            visible=visible, variation=coat.currentVariation, diffuse=dict(coat.mapD),
                            luminance=dict(coat.mapL), zones=dict(coat.mapZ), normal=dict(coat.mapN),
                            colors=list(coat.colorizeData or [])))
        return dict(pilot=session.charid, station=session.stationid, owned=sorted(owned),
                    registered=len(registered), inventoryBacked=sum(1 for row in registered.values() if (row.typeID or 0) > 0),
                    eligible=samples, fit=fit)
    finally:
        PreviewCharacterWnd.CloseIfOpen()


result = measure()
