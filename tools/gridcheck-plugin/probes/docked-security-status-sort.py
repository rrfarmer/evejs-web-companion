"""Measure Security Status sort keys, mixed values and saved column direction."""
from carbonui.control.scroll import VERSION
from carbonui.primitives.container import Container
from eve.client.script.ui.shared.neocom.charsheet.securityStatusPanel import SecurityStatusPanel
from utillib import KeyVal


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    crimewatch = sm.GetService('crimewatchSvc')
    live = crimewatch.GetSecurityStatusTransactions()
    dates = (134436229230000000L, 134436265870000000L, 134436301990000000L,
             134436338110000000L, 134436374230000000L)
    rows = [KeyVal(eventTypeID=event, eventDate=date, newValue=value, modification=change)
            for date, (event, value, change) in zip(dates, (
                (380, -1.756, None), (386, -0.254, None), (385, 0.254, 0.0125),
                (385, -0.253, -0.0025), (385, 1.6, 0.0)))]
    key = 'scrollsortby_%s' % VERSION
    original = dict(settings.user.ui.Get(key, {}))
    clean = dict(original)
    clean.pop('charsheet_securitystatus', None)
    root = Container()
    states = []
    try:
        settings.user.ui.Set(key, clean)
        crimewatch.GetSecurityStatusTransactions = lambda: list(reversed(rows))
        panel = SecurityStatusPanel(parent=root)
        panel.LoadPanel()
        scroll = panel.scroll
        headers = scroll.GetColumns()
        date_key = 'sort_' + headers[0]
        keys = [[str(node[date_key]), [scroll.GetSortValue(header, node, i) for i, header in enumerate(headers)][1:]]
                for node in scroll.GetNodes()]

        def read(step):
            states.append(dict(step=step, column=headers.index(scroll.GetSortBy()), reverse=bool(scroll.GetSortDirection()),
                               order=[str(node[date_key]) for node in scroll.GetNodes()]))

        read('initial')
        for step, index in [('change', 1), ('changeAgain', 1), ('status', 2), ('statusAgain', 2),
                            ('subject', 3), ('subjectAgain', 3), ('date', 0), ('dateAgain', 0)]:
            scroll.ChangeSortBy(headers[index])
            read(step)
        panel.LoadPanel()
        read('reload')
        return dict(station=session.stationid, headers=headers, states=states, sortKeys=keys,
                    rollbackCount=sum(row.eventTypeID == 386 for row in live))
    finally:
        del crimewatch.GetSecurityStatusTransactions
        root.Close()
        settings.user.ui.Set(key, original)


result = observe()
