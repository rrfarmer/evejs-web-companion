"""Measure how Security Status transaction details reuse the native window."""
import blue
from carbonui import uiconst
from carbonui.control.window import Window
from carbonui.primitives.container import Container
from eve.client.script.ui.shared.neocom.charsheet.securityStatusPanel import SecurityStatusPanel
from eve.client.script.ui.util import uix
from utillib import KeyVal


def observe():
    window_id = 'generictextbox2'
    if not session.stationid or Window.GetIfOpen(windowID=window_id):
        raise RuntimeError('Expected a docked pilot with transaction details closed')
    crimewatch = sm.GetService('crimewatchSvc')
    read = crimewatch.GetSecurityStatusTransactions
    live = read()
    rows = [KeyVal(eventTypeID=386, eventDate=134436229230000000L, newValue=-1.75, modification=None),
            KeyVal(eventTypeID=385, eventDate=134436265230000000L, newValue=-1.25, modification=0.0125)]
    root = Container(parent=uicore.layer.main, width=640, height=360)
    original_ui = uix.uicore
    states = []

    class ShiftedUI(object):
        def __getattr__(self, name):
            if name == 'uilib':
                return KeyVal(Key=lambda code: code == uiconst.VK_SHIFT)
            return getattr(original_ui, name)

    try:
        crimewatch.GetSecurityStatusTransactions = lambda: rows
        panel = SecurityStatusPanel(parent=root)
        panel.LoadPanel()
        nodes = panel.scroll.GetNodes()
        for _ in xrange(40):
            if all(node.panel for node in nodes):
                break
            blue.pyos.synchro.SleepWallclock(50)
        rollback = next(node for node in nodes if 'GM Intervention' in node.text)
        tags = next(node for node in nodes if node is not rollback)

        def snapshot(step, first):
            current = Window.GetIfOpen(windowID=window_id)
            if not current:
                raise RuntimeError('Expected a transaction details window')
            states.append(dict(step=step, reused=current is first, title=unicode(current.GetCaption()),
                               body=unicode(current.form.sr.text.GetValue(html=False)),
                               size=[current.width, current.height], minimum=list(current.GetMinSize()),
                               modal=uicore.registry.GetModalWindow() is current,
                               resizable=bool(current.IsResizeable())))
            return current

        rollback.panel.OnDblClick()
        first = snapshot('rollback', None)
        tags.panel.OnDblClick()
        snapshot('replace', first)
        try:
            uix.uicore = ShiftedUI()
            rollback.panel.OnDblClick()
        finally:
            uix.uicore = original_ui
        snapshot('shift-existing', first)
        root.Close()
        snapshot('source-closed', first)
        return dict(station=session.stationid, liveRollback=sum(row.eventTypeID == 386 for row in live),
                    states=states)
    finally:
        crimewatch.GetSecurityStatusTransactions = read
        uix.uicore = original_ui
        if not root.destroyed:
            root.Close()
        window = Window.GetIfOpen(windowID=window_id)
        if window:
            window.Close()


result = observe()
