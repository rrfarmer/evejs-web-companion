"""Measure saved base skin colors reached from the native Combat Log."""
import blue
from eve.client.script.ui.shared.killReport import KillReportWnd
from eve.client.script.ui.shared.portraitWindow.portraitWindow import PortraitWindow
from eve.client.script.ui.shared.preview import PreviewCharacterWnd


def observe():
    if session.charid != 140000003 or session.stationid != 60012607:
        raise RuntimeError('Expected the disposable Arnon observer')
    reports = {row.killID: row for row in sm.RemoteSvc('charMgr').GetRecentShipKillsAndLosses(25, None)}
    samples = []
    for kill_id, victim, tone, key in ((34, 140000002, 4, 'intaki_dark'), (28, 140000001, 130, 'intaki_light')):
        row = reports.get(kill_id)
        if not row or row.victimCharacterID != victim:
            raise RuntimeError('Missing skin-tone victim report %s' % kill_id)
        saved = sm.RemoteSvc('paperDollServer').GetPaperDollData(victim)
        colors = {color.colorID: color.colorNameA for color in saved.colors}
        if colors.get(5) != tone:
            raise RuntimeError('Missing saved skin color slot %s' % tone)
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
                raise RuntimeError('No completed skin-tone preview')
            layer = next((mod for mod in context.character.doll.buildDataManager.GetModifiersAsList(showHidden=True)
                          if mod.GetResPath().lower() == 'skintone/basic'), None)
            if not layer or layer.weight != 1:
                raise RuntimeError('Expected the saved base-skin modifier at weight one')
            samples.append(dict(killID=kill_id, victim=victim, saved=colors[5], key=key,
                                colors=[list(color[:3]) for color in layer.colorizeData],
                                weight=layer.weight, detail=dict(layer.mapL), zones=dict(layer.mapZ)))
        finally:
            PreviewCharacterWnd.CloseIfOpen()
            PortraitWindow.CloseIfOpen()
            KillReportWnd.CloseIfOpen('KillReportWnd')
    return dict(pilot=session.charid, station=session.stationid, samples=samples)


result = observe()