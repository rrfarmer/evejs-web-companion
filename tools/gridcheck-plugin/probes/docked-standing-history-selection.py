"""Measure native selection in Personal Standings history."""
from carbonui import uiconst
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
    ui = scroll_module.uicore
    blue = scroll_module.blue
    copied = []

    class ProjectedUI(object):
        def __init__(self, modifiers):
            self.modifiers = modifiers

        def __getattr__(self, name):
            if name == 'uilib':
                return KeyVal(Key=lambda code: code in self.modifiers)
            return getattr(ui, name)

    try:
        settings.user.ui.Set(key, clean)
        scroll = StandingsHistoryScroll(parent=root)
        scroll.Update(rows, 1000030)

        def record(step):
            cases.append(dict(step=step, order=[node.transaction.marker for node in scroll.GetNodes()],
                              selected=[node.transaction.marker for node in scroll.GetSelected()]))

        def act(step, perform, modifiers=()):
            scroll_module.uicore = ProjectedUI(modifiers)
            try:
                perform()
            finally:
                scroll_module.uicore = ui
            record(step)

        record('initial')
        act('keyboard-first', scroll.OnDown)
        act('keyboard-next', scroll.OnDown)
        act('keyboard-range', scroll.OnDown, [uiconst.VK_SHIFT])
        act('keyboard-shrink', scroll.OnUp, [uiconst.VK_SHIFT])
        act('pointer-toggle', lambda: scroll.SelectNode(scroll.GetNodes()[3]), [uiconst.VK_CONTROL])
        act('pointer-single', lambda: scroll.SelectNode(scroll.GetNodes()[0]))
        act('pointer-range', lambda: scroll.SelectNode(scroll.GetNodes()[2]), [uiconst.VK_SHIFT])
        scroll.ChangeSortBy(GetByLabel('UI/Common/Change'))
        record('sorted-with-selection')
        scroll.SelectAll()
        record('select-all')
        scroll_module.blue = KeyVal(pyos=KeyVal(SetClipboardData=lambda text: copied.append(unicode(text))))
        try:
            scroll.Copy()
        finally:
            scroll_module.blue = blue
        return dict(station=session.stationid, liveRows=len(live), cases=cases, copyWrites=copied)
    finally:
        settings.user.ui.Set(key, saved)
        root.Close()


result = observe()
