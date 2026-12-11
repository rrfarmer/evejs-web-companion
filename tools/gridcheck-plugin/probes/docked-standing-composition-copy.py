"""Capture the native corporation Standings selection and clipboard rows."""
import blue
from carbonui import uiconst
from carbonui.control import scroll as scroll_module
from carbonui.primitives.container import Container
from eve.client.script.ui.shared.neocom.charsheet.standingsPanel.standingCompositionScroll import StandingCompositionScroll
from localization import GetByLabel
from utillib import KeyVal


def observe():
    if not session.stationid or session.corpid < 98000000:
        raise RuntimeError('Expected a docked player corporation member')
    key = 'scrollsortby_%s' % scroll_module.VERSION
    saved = dict(settings.user.ui.Get(key, {}))
    clean = dict(saved)
    clean.pop('StandingCompositionScroll', None)
    root = Container(parent=uicore.layer.main, width=640, height=360)
    rows = [KeyVal(ownerID=owner_id, standing=value) for owner_id, value in
            ((140000003, 0.75004), (140000001, -0.5), (1000043, 100.0),
             (140000004, -0.00001), (140000002, 1.0))]
    steps, copies, notices = [], [], []
    ui = scroll_module.uicore
    message_player = scroll_module.message_player

    class ProjectedUI(object):
        def __init__(self, modifiers):
            self.modifiers = modifiers

        def __getattr__(self, name):
            if name == 'uilib':
                return KeyVal(Key=lambda code: code in self.modifiers)
            return getattr(ui, name)

    try:
        settings.user.ui.Set(key, clean)
        scroll = StandingCompositionScroll(parent=root)
        scroll.Update(rows, 1000030)

        def record(step):
            scroll_module.blue = KeyVal(pyos=KeyVal(SetClipboardData=lambda text: copies.append(unicode(text))))
            scroll_module.message_player = lambda text: notices.append(unicode(text))
            try:
                scroll.Copy()
            finally:
                scroll_module.blue = blue
                scroll_module.message_player = message_player
            steps.append(dict(step=step, selected=[node.composition.ownerID for node in scroll.GetSelected()],
                              copy=copies[-1], notice=notices[-1]))

        def select(index, modifiers):
            try:
                scroll_module.uicore = ProjectedUI(modifiers)
                scroll.SelectNode(scroll.GetNodes()[index])
            finally:
                scroll_module.uicore = ui

        record('all-unselected')
        select(1, [])
        record('single')
        select(3, [uiconst.VK_SHIFT])
        record('range')
        select(2, [uiconst.VK_CONTROL])
        record('toggle')
        scroll.ChangeSortBy(GetByLabel('UI/Common/Standing'))
        record('selected-sorted')
        scroll.DeselectAll()
        record('all-sorted')
        scroll.SelectAll()
        record('select-all')
        return dict(station=session.stationid, corporation=session.corpid, steps=steps)
    finally:
        settings.user.ui.Set(key, saved)
        root.Close()


result = observe()
