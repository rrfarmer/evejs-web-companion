"""Measure native arrow-key selection and clipboard order in Security Status history."""
import blue
from carbonui import uiconst
from carbonui.control import scroll as scroll_module
from carbonui.primitives.container import Container
from eve.client.script.ui.shared.neocom.charsheet.securityStatusPanel import SecurityStatusPanel
from utillib import KeyVal


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    crimewatch = sm.GetService('crimewatchSvc')
    live = crimewatch.GetSecurityStatusTransactions()
    rows = [KeyVal(eventTypeID=event, eventDate=134436229230000000L + index * 36000000000L,
                   newValue=float(index) - 1.75, modification=0.0125 if event == 385 else None)
            for index, event in enumerate((380, 385, 386, 385, 380))]
    ui = scroll_module.uicore
    key = 'scrollsortby_%s' % scroll_module.VERSION
    original = dict(settings.user.ui.Get(key, {}))
    clean = dict(original)
    clean.pop('charsheet_securitystatus', None)
    modifiers = set()
    copied = []
    host = Container(parent=uicore.layer.main, width=640, height=360)

    class ProjectedUI(object):
        def __getattr__(self, name):
            if name == 'uilib':
                return KeyVal(Key=lambda code: code in modifiers)
            return getattr(ui, name)

    try:
        settings.user.ui.Set(key, clean)
        crimewatch.GetSecurityStatusTransactions = lambda: rows
        panel = SecurityStatusPanel(parent=host)
        panel.LoadPanel()
        scroll = panel.scroll
        nodes = scroll.GetNodes()
        states = []
        for action, upward, active in (
            ('first', False, []), ('next', False, []), ('grow', False, [uiconst.VK_SHIFT]),
            ('grow-more', False, [uiconst.VK_SHIFT]), ('shrink', True, [uiconst.VK_SHIFT]),
            ('add', False, [uiconst.VK_CONTROL]), ('reverse-range', True, [uiconst.VK_SHIFT]),
            ('upper-bound', True, []), ('past-range', False, []), ('lower-bound', False, []),
            ('previous', True, []),
        ):
            modifiers.clear()
            modifiers.update(active)
            scroll_module.uicore = ProjectedUI()
            try:
                if upward:
                    scroll.OnUp()
                else:
                    scroll.OnDown()
            finally:
                scroll_module.uicore = ui
            scroll_module.blue = KeyVal(pyos=KeyVal(SetClipboardData=lambda text: copied.append(unicode(text))))
            try:
                scroll.Copy()
            finally:
                scroll_module.blue = blue
            states.append(dict(action=action, indexes=[nodes.index(node) for node in scroll.GetSelected()], copy=copied[-1]))
        return dict(station=session.stationid, liveRollback=sum(row.eventTypeID == 386 for row in live), states=states)
    finally:
        scroll_module.uicore = ui
        del crimewatch.GetSecurityStatusTransactions
        settings.user.ui.Set(key, original)
        host.Close()


result = observe()
