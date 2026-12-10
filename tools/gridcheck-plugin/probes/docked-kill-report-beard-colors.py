"""Measure default and hair-linked beard colors in docked Combat Log Full Body."""
import blue
from eve.client.script.ui.shared.killReport import KillReportWnd
from eve.client.script.ui.shared.portraitWindow.portraitWindow import PortraitWindow
from eve.client.script.ui.shared.preview import PreviewCharacterWnd


def observe():
    if session.charid != 140000003 or session.stationid != 60012607:
        raise RuntimeError('Expected the disposable Arnon observer')
    reports = {row.killID: row for row in sm.RemoteSvc('charMgr').GetRecentShipKillsAndLosses(25, None)}
    samples = []
    for kill_id, victim, beard, hair, style in ((34, 140000002, 390, None, 'beard_01'),
                                               (35, 140000008, 453, (44, 15), 'beard_07')):
        row = reports.get(kill_id)
        if not row or row.victimCharacterID != victim:
            raise RuntimeError('Missing beard-color victim report %s' % kill_id)
        saved = sm.RemoteSvc('paperDollServer').GetPaperDollData(victim)
        modifiers = {mod.modifierLocationID: mod.paperdollResourceID for mod in saved.modifiers}
        colors = {color.colorID: (color.colorNameA, color.colorNameBC) for color in saved.colors}
        if modifiers.get(16) != beard or colors.get(6) != hair:
            raise RuntimeError('Unexpected saved beard or hair palette')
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
            layers = {mod.GetResPath().lower(): mod
                      for mod in context.character.doll.buildDataManager.GetModifiersAsList(showHidden=True)}
            layer = layers.get('beard/' + style)
            if not layer or layer.weight != 1:
                raise RuntimeError('Expected painted beard at weight one')
            samples.append(dict(killID=kill_id, victim=victim, resource=beard, hair=hair,
                                hairStyle=modifiers.get(5), darkness=saved.appearance.hairDarkness,
                                colors=[list(color[:3]) for color in layer.colorizeData], weight=layer.weight))
        finally:
            PreviewCharacterWnd.CloseIfOpen()
            PortraitWindow.CloseIfOpen()
            KillReportWnd.CloseIfOpen('KillReportWnd')
    return dict(pilot=session.charid, station=session.stationid, samples=samples)


result = observe()