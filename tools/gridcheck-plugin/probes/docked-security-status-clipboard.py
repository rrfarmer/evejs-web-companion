"""Measure projected rollback labels and Security Status clipboard output."""
import blue
from carbonui.primitives.container import Container
from carbonui.util.various_unsorted import GetClipboardData
from eve.client.script.ui.shared.neocom.charsheet.securityStatusPanel import SecurityStatusPanel
from utillib import KeyVal


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    crimewatch = sm.GetService('crimewatchSvc')
    live = crimewatch.GetSecurityStatusTransactions()
    rows = [
        KeyVal(eventTypeID=380, eventDate=134436229230000000L, newValue=-1.75, modification=None),
        KeyVal(eventTypeID=386, eventDate=134436265870000000L, newValue=-0.25, modification=None),
        KeyVal(eventTypeID=385, eventDate=134436301990000000L, newValue=0.25, modification=0.0125)]
    root = Container()
    old_clipboard = GetClipboardData()
    try:
        crimewatch.GetSecurityStatusTransactions = lambda: rows
        panel = SecurityStatusPanel(parent=root)
        panel.LoadPanel()
        nodes = panel.scroll.GetNodes()
        panel.scroll.DeselectAll()
        panel.scroll.Copy()
        full = unicode(GetClipboardData())
        rollback = next(node for node in nodes if '-0.25' in node.text)
        panel.scroll.SelectNodes([rollback])
        panel.scroll.Copy()
        return dict(station=session.stationid, rollbackCount=sum(row.eventTypeID == 386 for row in live),
                    all=full, selected=unicode(GetClipboardData()), details=unicode(rollback.details),
                    hint=unicode(rollback.hint))
    finally:
        del crimewatch.GetSecurityStatusTransactions
        root.Close()
        blue.pyos.SetClipboardData(old_clipboard or u'')


result = observe()