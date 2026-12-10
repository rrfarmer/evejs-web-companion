"""Open the two saved Amarr robe victims from the native docked Combat Log."""

import blue
from eve.client.script.ui.shared.killReport import KillReportWnd
from eve.client.script.ui.shared.portraitWindow.portraitWindow import PortraitWindow
from eve.client.script.ui.shared.preview import PreviewCharacterWnd


def measure():
    if session.charid != 140000003 or session.stationid != 60012607:
        raise RuntimeError('Start on the disposable Arnon Combat Log observer')
    fixtures = ((30, 140000004, 16515, 0), (29, 140000005, 16516, 1))
    journal = sm.RemoteSvc('charMgr').GetRecentShipKillsAndLosses(25, None)
    reports = {row.killID: row for row in journal}
    locations = {row.modifierKey: row.modifierLocationID for row in cfg.paperdollModifierLocations}
    slots = ('outer', 'topouter', 'topmiddle', 'bottomouter', 'feet', 'hair')
    samples = []

    for kill_id, victim, style, hood_position in fixtures:
        if kill_id not in reports or reports[kill_id].victimCharacterID != victim:
            raise RuntimeError('The staged Combat Log report did not match')
        saved = sm.RemoteSvc('paperDollServer').GetPaperDollData(victim)
        stored_modifiers = {row.modifierLocationID: row for row in saved.modifiers}
        stored = {slot: tuple(stored_modifiers[locations[slot]])[1:] if locations[slot] in stored_modifiers else None
                  for slot in slots}
        if stored['outer'] != (style, hood_position):
            raise RuntimeError('Expected the saved robe and hood position')
        try:
            report_window = KillReportWnd.Open(windowID='KillReportWnd', killmail=reports[kill_id])
            report_window.OpenPortrait(victim)
            portrait = PortraitWindow.GetIfOpen()
            if portrait is None or portrait.charID != victim:
                raise RuntimeError('The report did not open the victim portrait')
            portrait.SwitchToFullBody()
            for _ in range(120):
                preview = PreviewCharacterWnd.GetIfOpen()
                context = preview and preview.previewContainer.context
                if context and context.charID == victim and getattr(context, 'boundingBox', None):
                    break
                blue.pyos.synchro.SleepWallclock(200)
            else:
                raise RuntimeError('No completed full-body robe preview')

            rendered = list(context.character.visualModel.meshes)
            layers = []
            for mod in context.character.doll.buildDataManager.GetModifiersAsList(showHidden=True):
                if not mod.respath.startswith(('outer/', 'topouter/', 'topmiddle/', 'bottomouter/', 'feet/',
                                               'hair/', 'dependants/hood/', 'topinner/torso_nude')):
                    continue
                meshes = [str(mesh.geometryResPath) for mesh in mod.meshes if mesh in rendered]
                layers.append(dict(path=mod.respath, weight=mod.weight, meshes=meshes, variation=mod.currentVariation))
            samples.append(dict(killID=kill_id, victim=victim, stored=stored, layers=layers))
        finally:
            PreviewCharacterWnd.CloseIfOpen()
            PortraitWindow.CloseIfOpen()
            KillReportWnd.CloseIfOpen('KillReportWnd')

    return dict(pilot=session.charid, station=session.stationid, samples=samples)


result = measure()
