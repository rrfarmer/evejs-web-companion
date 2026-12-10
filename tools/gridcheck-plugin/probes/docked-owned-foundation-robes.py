"""Measure Amarr Foundation robes on the disposable Arnon pilot."""

from types import FunctionType

import blue
import evetypes
import trinity
from eve.client.script.ui.shared.preview import PreviewCharacterWnd
from eve.common.script.util import paperDollUtil
from utillib import KeyVal


def measure(outfit_ids):
    pilot = session.charid
    if pilot != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the disposable Arnon wardrobe pilot')
    ids = (16515, 16516)
    service = sm.GetService('character')
    method = service.GetAvailableTypesByCategory.__func__
    ordinary = FunctionType(method.func_code, dict(method.func_globals, ROLE_CONTENT=0),
                            method.func_name, method.func_defaults, method.func_closure)
    sm.GetService('cc').ClearMyAvailabelTypeIDs()
    eligible = sorted(resource for resource, _, _ in ordinary(service, 'outer', 'female', 1) if resource in ids)
    if eligible != list(ids):
        raise RuntimeError('Unexpected eligible foundation robes: %r' % eligible)

    window = PreviewCharacterWnd.Open(charID=pilot)
    try:
        for _ in range(120):
            context = window.previewContainer.context
            if getattr(context, 'character', None) and getattr(context, 'boundingBox', None):
                break
            blue.pyos.synchro.SleepWallclock(200)
        else:
            raise RuntimeError('No completed native preview')

        def update():
            context.character.Update()
            context.character.WaitForUpdate()
            trinity.WaitForResourceLoads()

        def wear(resource):
            service.ApplyTypeToDoll(pilot, cfg.paperdollResources.Get(resource).resPath, doUpdate=False)
            update()

        def worn_types():
            types = service.characterMetadata[pilot].types
            return {key: types.get(key) for key in ('outer', 'topouter', 'topmiddle', 'bottomouter', 'feet')}

        def layer_state():
            manager = context.character.doll.buildDataManager
            rendered = list(context.character.visualModel.meshes)
            categories = ('hair/', 'topinner/', 'topmiddle/', 'topouter/', 'outer/', 'bottominner/',
                          'bottommiddle/', 'bottomouter/', 'feet/', 'hands/', 'dependants/hood/', 'dependants/ragdoll/')
            return [dict(path=layer.respath, weight=layer.weight,
                         drawn=sum(mesh in rendered for mesh in layer.meshes))
                    for layer in manager.GetModifiersAsList(showHidden=True) if layer.respath.startswith(categories)]

        paperDollUtil.CacheRequiredModifierLocatiosn()
        locations = paperDollUtil.MODIFIER_LOCATION_BY_KEY

        def required(types):
            rows = [KeyVal(modifierLocationID=locations[key], paperdollResourceID=resource)
                    for key, resource in types.iteritems() if resource is not None]
            try:
                return paperDollUtil.HasRequiredClothing('female', rows)
            except UserError as error:
                return error.msg

        wear(1017)
        before = worn_types()
        results = []
        for outfit_id in outfit_ids:
            wear(outfit_id)
            after = worn_types()
            outfit = service.GetModifierByCategory(pilot, 'outer')
            hood = service.GetModifierByCategory(pilot, 'dependants/hood')
            resource = cfg.paperdollResources.Get(outfit_id)
            layers = layer_state()
            hood_variations = []
            if hood:
                original = hood.currentVariation
                for variation in sorted(hood.GetVariations()):
                    hood = service.ApplyItemToDoll(pilot, 'dependants/hood', 'robeam1', variation=variation, doUpdate=False)
                    hood.IsDirty = True
                    update()
                    hood_variations.append(dict(variation=variation, geometry=dict(hood.meshGeometryResPaths),
                                                layers=layer_state()))
                hood.SetVariation(original)
                hood.IsDirty = True
                update()
            results.append(dict(id=outfit_id, after=after, layers=layers, typeID=resource.typeID,
                                name=evetypes.GetName(resource.typeID),
                                exception=resource.clothingRuleException,
                                removes=(resource.clothingRemovesCategory, resource.clothingRemovesCategory2),
                                covers=(resource.clothingAlsoCoversCategory, resource.clothingAlsoCoversCategory2),
                                clothed=required(after), outfitOnly=required(dict(outer=outfit_id)),
                                withoutShirt=required(dict(after, topmiddle=None)),
                                geometry=dict(outfit.meshGeometryResPaths), hood=hood_variations,
                                maps=dict(diffuse=outfit.mapD.get('body'), detail=outfit.mapL.get('body'), normal=outfit.mapN.get('body'),
                                          zones=outfit.mapZ.get('body'), specular=outfit.mapSRG.get('body')),
                                colorize=bool(outfit.colorize), colors=outfit.GetColorizeData()))
        wear(180)
        return dict(pilot=pilot, station=session.stationid, eligible=eligible, before=before,
                    afterLegwear=worn_types(), robes=results)
    finally:
        PreviewCharacterWnd.CloseIfOpen()


result = measure((16515,))
