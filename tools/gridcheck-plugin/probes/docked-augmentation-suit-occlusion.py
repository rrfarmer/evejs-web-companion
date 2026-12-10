"""Measure saved augmentations and native occlusion through equipping and clearing an augmentation suit."""

import blue
from eve.client.script.ui.shared.preview import PreviewCharacterWnd


def measure():
    fixtures = {140000006: (60012607, 16609, 2194), 140000011: (60015249, 16608, 2188)}
    pilot = session.charid
    if pilot not in fixtures or session.stationid != fixtures[pilot][0]:
        raise RuntimeError('Start on a disposable augmentation suit pilot')
    station, suit_id, body_id = fixtures[pilot]
    char = sm.GetService('character')
    slots = {'outer': 10, 'right': 157, 'left': 158, 'face': 201, 'body': 202}
    groups = {'left': 'makeup/armleft/', 'right': 'makeup/armright/',
              'body': 'makeup/bodyaugmentations/bodyaugmentation_', 'face': 'makeup/augmentations/'}
    window = PreviewCharacterWnd.Open(charID=pilot)
    try:
        for _ in range(120):
            context = window.previewContainer.context
            if getattr(context, 'character', None) and getattr(context, 'boundingBox', None):
                break
            blue.pyos.synchro.SleepWallclock(200)
        else:
            raise RuntimeError('No completed augmentation suit preview')
        manager = context.character.doll.buildDataManager

        def update():
            context.character.Update()
            context.character.WaitForUpdate()

        def snapshot():
            rows = {row.modifierLocationID: row.paperdollResourceID
                    for row in char.GetCharacterAppearanceInfo(pilot).modifiers}
            modifiers = manager.GetModifiersAsList(showHidden=True)
            layers = {}
            for group, prefix in groups.iteritems():
                layer = next((item for item in modifiers if item.respath.startswith(prefix)), None)
                if layer:
                    layers[group] = dict(path=layer.respath, weight=layer.weight,
                                         occlusion=manager.GetOcclusionWeight(layer))
            return dict(saved={slot: rows.get(location, 0) for slot, location in slots.iteritems()}, layers=layers)

        def wear(resource):
            char.ApplyTypeToDoll(pilot, cfg.paperdollResources.Get(resource).resPath, doUpdate=False)
            update()
            return snapshot()

        def clear_suit():
            char.ApplyItemToDoll(pilot, 'outer', None, removeFirst=True, doUpdate=False)
            update()
            return snapshot()

        arms = snapshot()
        covered_arms = wear(suit_id)
        restored_arms = clear_suit()
        body = wear(body_id)
        covered_body = wear(suit_id)
        restored_body = clear_suit()
        return dict(pilot=pilot, station=station, arms=arms, coveredArms=covered_arms, restoredArms=restored_arms,
                    body=body, coveredBody=covered_body, restoredBody=restored_body)
    finally:
        PreviewCharacterWnd.CloseIfOpen()


result = measure()
