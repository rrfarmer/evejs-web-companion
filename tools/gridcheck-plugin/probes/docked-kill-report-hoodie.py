"""Inspect the worn XIX hoodie combinations in the native docked character preview."""
import blue
from characterdata.npccharacters import iter_npc_characters
from eve.client.script.ui.shared.preview import PreviewCharacterWnd
from eve.common.script.paperDoll.paperDollDefinitions import AppearanceRow, ModifierRow
from utillib import KeyVal


def measure():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the disposable Arnon preview fixture')
    locations = dict((row.modifierKey, row.modifierLocationID) for row in cfg.paperdollModifierLocations)
    resources = dict(((row.resGender, row.resPath.lower()), row) for row in cfg.paperdollResources)
    samples = []
    for gender, code, hair in ((0, 'f', 'hair_bob_02'), (1, 'm', 'hair_armycut_03')):
        target = 140000004 if gender == 0 else next(char_id for char_id, info in iter_npc_characters()
                                                    if info.gender == gender and info.bloodlineID == 8)
        current = sm.RemoteSvc('paperDollServer').GetPaperDollData(target) if gender == 0 else None
        for variant in ('xix', 'xix_hq'):
            outer = 'outer/hoodie_%s01/types/hoodie_%s01_%s.type' % (code, code, variant)
            resource = resources[gender, outer]
            if current:
                modifiers = [row for row in current.modifiers if row.modifierLocationID != locations['outer']]
                dna = KeyVal(appearance=AppearanceRow(0.5), sculpts=current.sculpts, colors=current.colors, modifiers=modifiers)
            else:
                paths = [('hair', 'hair/%s/types/%s.type' % (hair, hair)),
                         ('topmiddle', 'topmiddle/shirtgm01/types/shirtgm01_extra03.type')]
                modifiers = [ModifierRow(locations[slot], resources[gender, path].paperdollResourceID, 0) for slot, path in paths]
                for slot in ('bottomouter', 'feet'):
                    row = next(row for (sex, path), row in resources.iteritems()
                               if sex == gender and path.startswith(slot + '/') and row.typeID is None)
                    modifiers.append(ModifierRow(locations[slot], row.paperdollResourceID, 0))
                dna = KeyVal(appearance=AppearanceRow(0.5), sculpts=[], colors=[], modifiers=modifiers)
            dna.modifiers.append(ModifierRow(locations['outer'], resource.paperdollResourceID, 0))
            try:
                window = PreviewCharacterWnd.Open(charID=target, dna=dna)
                for _ in range(105):
                    context = window.previewContainer.context
                    if context and getattr(context, 'boundingBox', None):
                        break
                    blue.pyos.synchro.SleepWallclock(150)
                else:
                    raise RuntimeError('No completed hoodie preview')
                doll = context.character.doll
                rendered = list(context.character.visualModel.meshes)
                categories = {}
                for modifier in doll.buildDataManager.GetModifiersAsList(showHidden=True):
                    kind = modifier.respath.split('/')[0]
                    if kind not in ('hair', 'topmiddle', 'outer', 'bottomouter', 'feet'):
                        continue
                    paths = [str(mesh.geometryResPath) for mesh in modifier.meshes if mesh in rendered]
                    categories.setdefault(kind, []).append(dict(path=modifier.respath, weight=modifier.weight, meshes=paths))
                samples.append(dict(gender=gender, variant=variant, item=resource.typeID,
                                    resource=resource.paperdollResourceID, categories=categories))
            finally:
                PreviewCharacterWnd.CloseIfOpen()
    return dict(pilot=session.charid, station=session.stationid, samples=samples)


result = measure()
