"""Measure native non-ship Kill Report preview windows through the Neocom."""
import blue
from eve.client.script.ui.shared.killReport import KillReportWnd
from eve.client.script.ui.shared.preview import PreviewWnd


def wait_for(predicate, message):
    for attempt in xrange(100):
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
neocom = sm.GetService('neocom')
group = lambda: neocom._GetBtnDataByWndCls(PreviewWnd)
type_ids = (35832, 35833)
try:
    report = KillReportWnd.Open(killmail=reports[28])
    report.OpenPreview(type_ids[0])
    preview = wait_for(PreviewWnd.GetIfOpen, 'No non-ship Preview')
    wait_for(lambda: preview.typeID == type_ids[0], 'First structure did not preview')
    wait_for(lambda: group() and group().btnUI, 'No Preview Neocom button')
    preview.left, preview.top = 168, 106
    preview.width, preview.height = 705, 510
    initial = bounds(preview)
    preview.RegisterPositionAndSize()
    preview.Minimize(animate=False)
    wait_for(preview.IsMinimized, 'Preview did not minimize')
    data = group()
    minimized_ids = [entry.id for entry in data.children]
    data.btnUI.OnClickCommand()
    wait_for(lambda: not preview.IsMinimized(), 'Neocom did not restore Preview')
    restored = bounds(preview)
    preview.Minimize(animate=False)
    wait_for(preview.IsMinimized, 'Preview did not minimize a second time')
    report.OpenPreview(type_ids[1])
    wait_for(lambda: preview.typeID == type_ids[1], 'Second structure did not preview')
    wait_for(lambda: not preview.IsMinimized(), 'New type did not restore existing Preview')
    reused = PreviewWnd.GetIfOpen() is preview
    replacement = bounds(preview)
    caption = preview.GetCaption()
    preview.CloseByUser()
    wait_for(lambda: not group(), 'Closed Preview Neocom button remained')
    report.OpenPreview(type_ids[0])
    reopened = wait_for(PreviewWnd.GetIfOpen, 'No Preview after close')
    settled = bounds(reopened)
finally:
    PreviewWnd.CloseIfOpen()
    KillReportWnd.CloseIfOpen()

result = dict(station=session.stationid, types=type_ids, group=data.id, icon=data.iconPath, caption=caption,
              during=minimized_ids, initial=initial, restored=restored, reused=reused,
              replacement=replacement, reopened=settled)
