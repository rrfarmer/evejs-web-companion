"""Capture the native Journal mission selection and clipboard actions."""
from carbonui import uiconst
from carbonui.control import scroll as scroll_module
from eve.client.script.ui.shared.neocom.journal import JournalWindow
from localization import GetByLabel
from utillib import KeyVal


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    journal = sm.GetService('journal')
    details = journal.GetMyAgentJournalDetails
    live = details()
    source = [(2, False, 'UI/Agents/MissionTypes/Encounter', 'Zulu', 3012018, None, [], False, False, None),
              (1, True, 'UI/Agents/MissionTypes/Encounter', 'Alpha', 3016815, None, [], False, False, None),
              (1, False, 'UI/Agents/MissionTypes/Encounter', 'Beta', 3013471, None, [], False, False, None)]
    key = 'scrollsortby_%s' % scroll_module.VERSION
    saved = dict(settings.user.ui.Get(key, {}))
    clean = dict(saved)
    clean.pop('agentjournalscroll0', None)
    ui, blue, message = scroll_module.uicore, scroll_module.blue, scroll_module.message_player
    cases, copies, notices = [], [], []

    class ProjectedUI(object):
        def __init__(self, modifiers):
            self.modifiers = modifiers

        def __getattr__(self, name):
            if name == 'uilib':
                return KeyVal(Key=lambda code: code in self.modifiers)
            return getattr(ui, name)

    wnd = JournalWindow.Open()
    try:
        settings.user.ui.Set(key, clean)
        journal.GetMyAgentJournalDetails = lambda: (source, live[1])
        wnd.ShowAgentTab(0)
        journal.GetMyAgentJournalDetails = details
        scroll = wnd.sr.scroll

        def record(step, perform=lambda: None, modifiers=()):
            scroll_module.uicore = ProjectedUI(modifiers)
            try:
                perform()
            finally:
                scroll_module.uicore = ui
            scroll_module.blue = KeyVal(pyos=KeyVal(SetClipboardData=lambda text: copies.append(unicode(text))))
            scroll_module.message_player = lambda text: notices.append(unicode(text))
            try:
                scroll.Copy()
            finally:
                scroll_module.blue = blue
                scroll_module.message_player = message
            cases.append(dict(step=step, order=[node.agentID for node in scroll.GetNodes()],
                              selected=[node.agentID for node in scroll.GetSelected()],
                              copy=copies[-1], notice=notices[-1]))

        def select(index):
            scroll.SelectNode(scroll.GetNodes()[index])

        record('initial')
        record('keyboard-first', scroll.OnDown)
        record('keyboard-next', scroll.OnDown)
        record('pointer-single', lambda: select(0))
        record('pointer-shift', lambda: select(2), [uiconst.VK_SHIFT])
        record('pointer-clear', lambda: select(2), [uiconst.VK_CONTROL])
        record('pointer-control', lambda: select(1), [uiconst.VK_CONTROL])
        record('select-all', scroll.SelectAll)
        record('sorted', lambda: scroll.ChangeSortBy(GetByLabel('UI/Journal/JournalWindow/Agents/HeaderMission')))
        return dict(station=session.stationid, liveRows=len(live[0]), cases=cases)
    finally:
        journal.GetMyAgentJournalDetails = details
        settings.user.ui.Set(key, saved)
        wnd.Close()


result = observe()
