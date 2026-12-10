"""Measure the native Kill Report group through minimize, restore and close."""
import blue
from eve.client.script.ui.shared.killReport import KillReportWnd
from eve.client.script.ui.shared.neocom.neocom.neocomPanelEntries import PanelEntryWindow


def wait_for(predicate, message):
    for attempt in xrange(80):
        value = predicate()
        if value:
            return value
        blue.synchro.SleepWallclock(150)
    raise RuntimeError(message)


def descendants(container):
    for child in getattr(container, 'children', ()):
        yield child
        for nested in descendants(child):
            yield nested


if session.stationid != 60012607 or session.charid != 140000003:
    raise RuntimeError('Expected the disposable Arnon observer')
reports = {row.killID: row for row in sm.RemoteSvc('charMgr').GetRecentShipKillsAndLosses(25, None)}
neocom = sm.GetService('neocom')
group = lambda: neocom._GetBtnDataByWndCls(KillReportWnd)
normal_id = 'KillReportWnd'
shifted_id = 'KillReport_34'
try:
    normal = KillReportWnd.Open(windowID=normal_id, killmail=reports[28])
    data = wait_for(group, 'Neocom did not add the report')
    button = wait_for(lambda: getattr(data, 'btnUI', None), 'Neocom button did not load')
    normal.UpdateAlignment()
    initial = list(normal.GetAbsolute())
    normal.Minimize(animate=False)
    wait_for(normal.IsMinimized, 'Header action did not minimize')
    while_minimized = list(child.id for child in group().children)
    button.OnClickCommand()
    wait_for(lambda: not normal.IsMinimized(), 'Single Neocom button did not restore')
    normal.UpdateAlignment()
    restored = list(normal.GetAbsolute())
    front = normal.GetParentLayer().children[0]
    front_after_restore = getattr(front, 'windowID', front.name)
    shifted = KillReportWnd.Open(windowID=shifted_id, killmail=reports[34])
    wait_for(lambda: len(group().children) == 2, 'Second report did not group')
    grouped_id = group().id
    shifted.Minimize(animate=False)
    button = group().btnUI
    button.OnClickCommand()
    panel = wait_for(lambda: button._openNeocomPanel, 'No group picker')
    entries = [entry for entry in descendants(panel) if isinstance(entry, PanelEntryWindow)]
    choices = [(entry.btnData.id, entry.GetLabel()) for entry in entries]
    next(entry for entry in entries if entry.btnData.id == shifted_id).OnClick()
    wait_for(lambda: not shifted.IsMinimized(), 'Shift report did not restore from group')
    shifted.CloseByUser()
    wait_for(lambda: len(group().children) == 1, 'Group did not shrink')
    after_shift_close = [child.id for child in group().children]
    normal.CloseByUser()
    wait_for(lambda: not group(), 'Empty group remained in Neocom')
finally:
    neocom.CloseAllPanels()
    KillReportWnd.CloseIfOpen(shifted_id)
    KillReportWnd.CloseIfOpen(normal_id)

result = dict(station=session.stationid, group=grouped_id, whileMinimized=while_minimized,
              rectBefore=initial, rectRestored=restored, frontAfterRestore=front_after_restore,
              choices=choices, selected=shifted_id,
              afterShiftClose=after_shift_close, afterLastClose=bool(group()))
