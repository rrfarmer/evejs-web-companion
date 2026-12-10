"""Measure registered Kill Report, Portrait and Full Body geometry across reopen."""
import blue
from eve.client.script.ui.shared.killReport import KillReportWnd
from eve.client.script.ui.shared.portraitWindow.portraitWindow import PortraitWindow
from eve.client.script.ui.shared.preview import PreviewCharacterWnd


def wait_for(predicate, message):
    for attempt in xrange(100):
        value = predicate()
        if value:
            return value
        blue.synchro.SleepWallclock(200)
    raise RuntimeError(message)


def rectangle(window):
    window.UpdateAlignment()
    return list(window.GetAbsolute())


def place(window, left, top, width=None, height=None):
    window.left = left
    window.top = top
    if width is not None:
        window.width = width
        window.height = height
    bounds = rectangle(window)
    window.RegisterPositionAndSize()
    if list(window.GetRegisteredPositionAndSize()[:4]) != bounds:
        raise RuntimeError('Window geometry was not registered: %s' % window.windowID)
    return bounds


if session.stationid != 60012607 or session.charid != 140000003:
    raise RuntimeError('Expected the disposable Arnon observer')
reports = {row.killID: row for row in sm.RemoteSvc('charMgr').GetRecentShipKillsAndLosses(25, None)}
if 28 not in reports or 34 not in reports:
    raise RuntimeError('Expected both saved kill reports')


def open_report(window_id, kill_id):
    return KillReportWnd.Open(windowID=window_id, killmail=reports[kill_id])


normal_id = 'KillReportWnd'
shifted_id = 'KillReport_34'
victim = reports[28].victimCharacterID
try:
    normal = open_report(normal_id, 28)
    moved_normal = place(normal, 125, 72, 702, 670)
    shifted = open_report(shifted_id, 34)
    moved_shifted = place(shifted, 182, 110, 677, 654)
    normal.CloseByUser()
    shifted.CloseByUser()
    normal = open_report(normal_id, 28)
    shifted = open_report(shifted_id, 34)
    reopened_normal = rectangle(normal)
    reopened_shifted = rectangle(shifted)
    shifted.CloseByUser()

    normal.OpenPortrait(victim)
    portrait = wait_for(PortraitWindow.GetIfOpen, 'Portrait did not open')
    moved_portrait = place(portrait, 92, 76)
    portrait.SwitchToFullBody()
    preview = wait_for(PreviewCharacterWnd.GetIfOpen, 'Full Body did not open')
    moved_preview = place(preview, 210, 124, 628, 527)
    preview.SwitchToPortrait(victim)
    portrait = wait_for(PortraitWindow.GetIfOpen, 'Portrait did not reopen')
    reopened_portrait = rectangle(portrait)
    portrait.SwitchToFullBody()
    preview = wait_for(PreviewCharacterWnd.GetIfOpen, 'Full Body did not reopen')
    reopened_preview = rectangle(preview)
finally:
    PreviewCharacterWnd.CloseIfOpen()
    PortraitWindow.CloseIfOpen()
    KillReportWnd.CloseIfOpen(shifted_id)
    KillReportWnd.CloseIfOpen(normal_id)

result = dict(station=session.stationid, pilot=session.charid,
              normal=dict(moved=moved_normal, reopened=reopened_normal),
              shifted=dict(moved=moved_shifted, reopened=reopened_shifted),
              portrait=dict(moved=moved_portrait, reopened=reopened_portrait),
              fullBody=dict(moved=moved_preview, reopened=reopened_preview))
