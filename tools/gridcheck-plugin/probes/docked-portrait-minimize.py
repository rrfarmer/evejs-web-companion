"""Measure native Portrait and Full Body window switching and Neocom restore."""
import blue
from eve.client.script.ui.shared.killReport import KillReportWnd
from eve.client.script.ui.shared.portraitWindow.portraitWindow import PortraitWindow
from eve.client.script.ui.shared.preview import PreviewCharacterWnd


def wait_for(predicate, message):
    for attempt in xrange(100):
        value = predicate()
        if value:
            return value
        blue.synchro.SleepWallclock(150)
    raise RuntimeError(message)


def measure(window):
    group = wait_for(lambda: neocom._GetBtnDataByWndCls(window.__class__), 'No character window Neocom group')
    button = wait_for(lambda: group.btnUI, 'No character window Neocom button')
    window.left = 184
    window.top = 122
    if isinstance(window, PreviewCharacterWnd):
        window.width = 628
        window.height = 527
    window.UpdateAlignment()
    window.RegisterPositionAndSize()
    before = list(window.GetAbsolute())
    window.Minimize(animate=False)
    wait_for(window.IsMinimized, 'Character window did not minimize')
    during = neocom._GetBtnDataByWndCls(window.__class__)
    button.OnClickCommand()
    wait_for(lambda: not window.IsMinimized(), 'Neocom did not restore character window')
    window.UpdateAlignment()
    after = list(window.GetAbsolute())
    return dict(id=window.windowID, target=window.charID, caption=window.GetCaption(),
                icon=group.iconPath, group=group.id, during=[child.id for child in during.children],
                before=before, after=after, front=window.GetParentLayer().children[0] is window)


if session.stationid != 60012607 or session.charid != 140000003:
    raise RuntimeError('Expected the disposable Arnon observer')
reports = {row.killID: row for row in sm.RemoteSvc('charMgr').GetRecentShipKillsAndLosses(25, None)}
neocom = sm.GetService('neocom')
try:
    report = KillReportWnd.Open(killmail=reports[28])
    report.OpenPortrait(reports[28].victimCharacterID)
    portrait = wait_for(PortraitWindow.GetIfOpen, 'No portrait')
    portrait_state = measure(portrait)
    portrait.SwitchToFullBody()
    preview = wait_for(PreviewCharacterWnd.GetIfOpen, 'No full body')
    wait_for(lambda: not neocom._GetBtnDataByWndCls(PortraitWindow), 'Portrait group remained')
    preview_state = measure(preview)
    preview.SwitchToPortrait(preview.charID)
    portrait = wait_for(PortraitWindow.GetIfOpen, 'No portrait after switch back')
    wait_for(lambda: not neocom._GetBtnDataByWndCls(PreviewCharacterWnd), 'Full Body group remained')
    returned = portrait.charID
    portrait.CloseByUser()
    wait_for(lambda: not neocom._GetBtnDataByWndCls(PortraitWindow), 'Closed portrait group remained')
finally:
    PreviewCharacterWnd.CloseIfOpen()
    PortraitWindow.CloseIfOpen()
    KillReportWnd.CloseIfOpen()

result = dict(station=session.stationid, portrait=portrait_state, preview=preview_state, returned=returned)
