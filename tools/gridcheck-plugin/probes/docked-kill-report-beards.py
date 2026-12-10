"""Measure saved beard modifiers reached from the native Combat Log."""
import blue
from eve.client.script.ui.shared.killReport import KillReportWnd
from eve.client.script.ui.shared.portraitWindow.portraitWindow import PortraitWindow
from eve.client.script.ui.shared.preview import PreviewCharacterWnd


def observe():
    if session.charid != 140000003 or session.stationid != 60012607:
        raise RuntimeError('Expected the disposable Arnon observer')
    reports = {row.killID: row for row in sm.RemoteSvc('charMgr').GetRecentShipKillsAndLosses(25, None)}
    samples = []
    for kill_id, victim, resource, style in ((34, 140000002, 390, 'beard_01'), (35, 140000008, 43, 'fiveoc')):
        row = reports.get(kill_id)
        if not row or row.victimCharacterID != victim:
            raise RuntimeError('Missing beard victim report %s' % kill_id)
        saved = sm.RemoteSvc('paperDollServer').GetPaperDollData(victim)
        modifiers = {row.modifierLocationID: row.paperdollResourceID for row in saved.modifiers}
        if modifiers.get(16) != resource:
            raise RuntimeError('Missing saved beard slot %s' % resource)
        try:
            report = KillReportWnd.Open(windowID='KillReportWnd', killmail=row)
            report.OpenPortrait(victim)
            portrait = PortraitWindow.GetIfOpen()
            if not portrait or portrait.charID != victim:
                raise RuntimeError('Expected the victim portrait')
            portrait.SwitchToFullBody()
            for _ in xrange(100):
                preview = PreviewCharacterWnd.GetIfOpen()
                context = preview and preview.previewContainer.context
                if context and context.charID == victim and getattr(context, 'boundingBox', None):
                    break
                blue.pyos.synchro.SleepWallclock(200)
            else:
                raise RuntimeError('No completed beard preview')
            layers = [dict(path=mod.GetResPath(), weight=mod.weight, diffuse=dict(mod.mapD),
                           colorize=dict(mod.mapL), zones=dict(mod.mapZ), stubble=mod.stubblePath)
                      for mod in context.character.doll.buildDataManager.GetModifiersAsList(showHidden=True)
                      if mod.GetResPath().lower().startswith('beard/')]
            if not any(layer['path'].lower().endswith('/' + style) and layer['weight'] == 1 for layer in layers):
                raise RuntimeError('No active saved beard layer %s' % style)
            samples.append(dict(killID=kill_id, victim=victim, saved=modifiers[16], style=style, layers=layers))
        finally:
            PreviewCharacterWnd.CloseIfOpen()
            PortraitWindow.CloseIfOpen()
            KillReportWnd.CloseIfOpen('KillReportWnd')
    return dict(pilot=session.charid, station=session.stationid, samples=samples)


result = observe()