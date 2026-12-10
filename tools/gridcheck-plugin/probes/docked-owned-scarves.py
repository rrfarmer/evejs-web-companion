"""Measure the scarf on both disposable docked pilots."""

from types import FunctionType

import blue
from eve.client.script.ui.shared.preview import PreviewCharacterWnd
from eve.common.script.util import paperDollUtil
from utillib import KeyVal


def measure():
    fixtures = {
        140000006: (60012607, 'female', 1, 16428, 1017),
        140000011: (60015249, 'male', 4, 16429, 77),
    }
    pilot = session.charid
    if pilot not in fixtures or session.stationid != fixtures[pilot][0]:
        raise RuntimeError('Start on a disposable scarf fixture')
    station, model, race, scarf_id, overshirt_id = fixtures[pilot]
    service = sm.GetService('character')
    method = service.GetAvailableTypesByCategory.__func__
    ordinary = FunctionType(method.func_code, dict(method.func_globals, ROLE_CONTENT=0),
                            method.func_name, method.func_defaults, method.func_closure)
    sm.GetService('cc').ClearMyAvailabelTypeIDs()
    eligible = sorted(resource for resource, _, _ in ordinary(service, 'outer', model, race)
                      if resource in (16428, 16429))
    if eligible != [scarf_id]:
        raise RuntimeError('Unexpected eligible scarves: %r' % eligible)

    window = PreviewCharacterWnd.Open(charID=pilot)
    try:
        for _ in range(120):
            context = window.previewContainer.context
            if getattr(context, 'character', None) and getattr(context, 'boundingBox', None):
                break
            blue.pyos.synchro.SleepWallclock(200)
        else:
            raise RuntimeError('No completed native preview')

        def wear(resource):
            service.ApplyTypeToDoll(pilot, cfg.paperdollResources.Get(resource).resPath, doUpdate=False)
            context.character.Update()
            context.character.WaitForUpdate()

        def layer_state():
            manager = context.character.doll.buildDataManager
            rendered = list(context.character.visualModel.meshes)
            categories = ('topinner/', 'topmiddle/', 'topouter/', 'outer/', 'bottomouter/', 'feet/',
                          'hands/', 'dependants/sleeves')
            return [dict(path=layer.respath, weight=layer.weight, drawn=sum(mesh in rendered for mesh in layer.meshes))
                    for layer in manager.GetModifiersAsList(showHidden=True)
                    if layer.respath.startswith(categories)]

        def worn_types():
            types = service.characterMetadata[pilot].types
            return {key: types.get(key) for key in ('outer', 'topouter', 'topmiddle', 'bottomouter', 'feet')}

        wear(overshirt_id)
        before = worn_types()
        before_layers = layer_state()
        wear(scarf_id)
        after = worn_types()
        scarf = service.GetModifierByCategory(pilot, 'outer')
        paperDollUtil.CacheRequiredModifierLocatiosn()
        locations = paperDollUtil.MODIFIER_LOCATION_BY_KEY

        def required_clothing(types):
            rows = [KeyVal(modifierLocationID=locations[key], paperdollResourceID=resource)
                    for key, resource in types.iteritems() if resource is not None]
            try:
                return paperDollUtil.HasRequiredClothing(model, rows)
            except UserError as error:
                return error.msg

        resource = cfg.paperdollResources.Get(scarf_id)
        return dict(pilot=pilot, station=station, model=model, id=scarf_id, eligible=eligible,
                    exception=resource.clothingRuleException, removeLocation=resource.clothingRemovesCategory,
                    before=before, beforeLayers=before_layers, after=after, layers=layer_state(),
                    clothed=required_clothing(after), withoutShirt=required_clothing(dict(after, topmiddle=None)),
                    maps=dict(diffuse=scarf.mapD.get('body'), normal=scarf.mapN.get('body'), zones=scarf.mapZ.get('body')),
                    colorize=bool(scarf.colorize), geometry=dict(scarf.meshGeometryResPaths))
    finally:
        PreviewCharacterWnd.CloseIfOpen()


result = measure()
