"""Measure the native personal Standings history column sort and tie order."""
from carbonui.control import scroll as scroll_module
from carbonui.primitives.container import Container
from eve.client.script.ui.shared.neocom.charsheet.standingsPanel.standingsHistoryScroll import StandingsHistoryScroll
from localization import GetByLabel
from utillib import KeyVal


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    standing = sm.GetService('standing')
    live = standing.GetStandingTransactions(1000030, session.charid)
    key = 'scrollsortby_%s' % scroll_module.VERSION
    scroll_id = 'StandingsHistoryScroll2'
    saved = dict(settings.user.ui.Get(key, {}))
    clean = dict(saved)
    clean.pop(scroll_id, None)
    root = Container(parent=uicore.layer.main, width=640, height=360)
    data = [(1, 49, 0.34), (2, 84, -0.15), (3, 25, 0.34), (4, 49, 0.10004), (5, 84, 0.10003)]
    rows = [KeyVal(eventDateTime=134436229230000000L + marker * 864000000000L,
                   marker=marker, eventTypeID=event, modification=change,
                   fromID=1000030, int_1=None, int_2=None, int_3=None, msg=None)
            for marker, event, change in data]
    cases = []
    try:
        settings.user.ui.Set(key, clean)
        scroll = StandingsHistoryScroll(parent=root)
        scroll.Update(rows, 1000030)

        def record(step):
            cases.append(dict(step=step, by=scroll.GetSortBy(), descending=bool(scroll.GetSortDirection()),
                              order=[node.transaction.marker for node in scroll.GetNodes()]))

        record('default')
        for step, column in (('change', 'UI/Common/Change'), ('change-reversed', 'UI/Common/Change'),
                             ('reason', 'UI/Common/Reason'), ('reason-reversed', 'UI/Common/Reason'),
                             ('date', 'UI/Common/Date'), ('date-reversed', 'UI/Common/Date'),
                             ('event', None)):
            scroll.ChangeSortBy(GetByLabel(column) if column else '')
            record(step)
        scroll.Close()
        scroll = StandingsHistoryScroll(parent=root)
        scroll.Update(rows, 1000030)
        record('reopen')
    finally:
        settings.user.ui.Set(key, saved)
        root.Close()
    return dict(station=session.stationid, liveRows=len(live), cases=cases)


result = observe()
