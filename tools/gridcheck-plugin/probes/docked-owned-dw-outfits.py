"""Measure the outfit on both disposable docked pilots."""

from types import FunctionType

import blue
from eve.client.script.ui.shared.preview import PreviewCharacterWnd
from eve.common.script.util import paperDollUtil
from utillib import KeyVal


def measure():
    fixtures = {
        140000006: (60012607, 'female', 1, 16431, 1017),
        140000011: (60015249, 'male', 4, 16437, 77),
    }
    pilot = session.charid
    if pilot not in fixtures or session.stationid != fixtures[pilot][0]:
        raise RuntimeError('Start on a disposable outfit fixture')
    station, model, race, outfit_id, overshirt_id = fixtures[pilot]
    service = sm.GetService('character')
    method = service.GetAvailableTypesByCategory.__func__
    ordinary = FunctionType(method.func_code, dict(method.func_globals, ROLE_CONTENT=0),
                            method.func_name, method.func_defaults, method.func_closure)
    sm.GetService('cc').ClearMyAvailabelTypeIDs()
    eligible = sorted(resource for resource, _, _ in ordinary(service, 'outer', model, race)
                      if resource in (16431, 16437))
    if eligible != [outfit_id]:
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
            categories = ('topinner/', 'topmiddle/', 'topouter/', 'outer/', 'bottominner/', 'bottommiddle/', 'bottomouter/', 'feet/',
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
        wear(outfit_id)
        after = worn_types()
        outfit = service.GetModifierByCategory(pilot, 'outer')
        paperDollUtil.CacheRequiredModifierLocatiosn()
        locations = paperDollUtil.MODIFIER_LOCATION_BY_KEY

        def required_clothing(types):
            rows = [KeyVal(modifierLocationID=locations[key], paperdollResourceID=resource)
                    for key, resource in types.iteritems() if resource is not None]
            try:
                return paperDollUtil.HasRequiredClothing(model, rows)
            except UserError as error:
                return error.msg

        resource = cfg.paperdollResources.Get(outfit_id)
        layers_with_shirt = layer_state()
        service.ApplyItemToDoll(pilot, 'topmiddle', None, removeFirst=True, doUpdate=False)
        context.character.Update()
        context.character.WaitForUpdate()
        return dict(pilot=pilot, station=station, model=model, id=outfit_id, eligible=eligible,
                    exception=resource.clothingRuleException, removeLocation=resource.clothingRemovesCategory,
                    covers=(resource.clothingAlsoCoversCategory, resource.clothingAlsoCoversCategory2),
                    before=before, beforeLayers=before_layers, after=after, layers=layers_with_shirt,
                    layersWithoutShirt=layer_state(),
                    clothed=required_clothing(after), outfitOnly=required_clothing(dict(after, topmiddle=None, bottomouter=None, feet=None)),
                    withoutOutfit=required_clothing(dict(after, outer=None, bottomouter=None, feet=None)),
                    maps=dict(diffuse=outfit.mapD.get('body'), normal=outfit.mapN.get('body'), zones=outfit.mapZ.get('body'), mask=outfit.mapMask.get('body')),
                    colorize=bool(outfit.colorize), geometry=dict(outfit.meshGeometryResPaths))
    finally:
        PreviewCharacterWnd.CloseIfOpen()


result = measure()
