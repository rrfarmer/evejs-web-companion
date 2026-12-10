"""Measure the native Portrait panel, sprite and View Full Body control."""
import blue
from eve.client.script.ui.shared.killReport import KillReportWnd
from eve.client.script.ui.shared.portraitWindow.portraitWindow import PortraitWindow


def wait_for(predicate, message):
    for attempt in xrange(80):
        value = predicate()
        if value:
            return value
        blue.synchro.SleepWallclock(150)
    raise RuntimeError(message)


def bounds(control):
    control.UpdateAlignment()
    return list(control.GetAbsolute())


if session.stationid != 60012607 or session.charid != 140000003:
    raise RuntimeError('Expected the disposable Arnon observer')
reports = {row.killID: row for row in sm.RemoteSvc('charMgr').GetRecentShipKillsAndLosses(25, None)}
victim = reports[28].victimCharacterID
try:
    report = KillReportWnd.Open(killmail=reports[28])
    report.OpenPortrait(victim)
    window = wait_for(PortraitWindow.GetIfOpen, 'No Portrait')
    wait_for(lambda: window.pic.width or window.pic.texture, 'Portrait sprite did not load')
    blue.synchro.SleepWallclock(600)
    window.left, window.top = 184, 122
    panel, content = bounds(window), bounds(window.content)
    image_holder, image = bounds(window.picParent), bounds(window.pic)
    group, action = bounds(window.switchBtn.parent), bounds(window.switchBtn)
    caption = window.GetCaption()
    window.RegisterPositionAndSize()
    registered = list(window.GetRegisteredPositionAndSize()[:4])
finally:
    PortraitWindow.CloseIfOpen()
    KillReportWnd.CloseIfOpen()

result = dict(station=session.stationid, target=victim, caption=caption, panel=panel, content=content,
              imageHolder=image_holder, image=image, group=group, action=action, registered=registered)
