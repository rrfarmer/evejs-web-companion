"""Measure native Security Status modifier selection, copy and Details actions."""
import blue
from carbonui import uiconst
from carbonui.control import scroll as scroll_module
from carbonui.primitives.container import Container
from eve.client.script.ui.shared.neocom.charsheet.securityStatusPanel import SecurityStatusPanel
from eve.client.script.ui.shared.standings import transaction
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
    prompts = []
    copied = []
    original_text_box = transaction.uix.TextBox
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
        selections = []
        for name, index, active in (
            ('single', 1, []), ('range', 3, [uiconst.VK_SHIFT]), ('rangeShrink', 2, [uiconst.VK_SHIFT]),
            ('toggle', 4, [uiconst.VK_CONTROL]), ('addRange', 2, [uiconst.VK_CONTROL, uiconst.VK_SHIFT]),
            ('toggleOff', 3, [uiconst.VK_CONTROL]), ('reset', 0, [])
        ):
            modifiers.clear()
            modifiers.update(active)
            try:
                scroll_module.uicore = ProjectedUI()
                scroll.SelectNode(nodes[index])
            finally:
                scroll_module.uicore = ui
            try:
                scroll_module.blue = KeyVal(pyos=KeyVal(SetClipboardData=lambda text: copied.append(unicode(text))))
                scroll.Copy()
            finally:
                scroll_module.blue = blue
            selections.append(dict(step=name, indexes=[nodes.index(node) for node in scroll.GetSelected()],
                                   copy=copied[-1]))
        for _ in xrange(40):
            if nodes[2].panel:
                break
            blue.pyos.synchro.SleepWallclock(50)
        entry = nodes[2].panel
        if not entry:
            raise RuntimeError('Expected a visible rollback row')
        transaction.uix.TextBox = lambda title, text: prompts.append(dict(title=unicode(title), text=unicode(text)))
        entry.OnClick()
        single_details = len(prompts)
        entry.OnDblClick()
        return dict(station=session.stationid, liveRollback=sum(row.eventTypeID == 386 for row in live),
                    selections=selections, singleDetails=single_details, details=prompts)
    finally:
        scroll_module.uicore = ui
        transaction.uix.TextBox = original_text_box
        del crimewatch.GetSecurityStatusTransactions
        settings.user.ui.Set(key, original)
        host.Close()


result = observe()
