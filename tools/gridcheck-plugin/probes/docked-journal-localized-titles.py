"""Read the Journal's localized mission cells and their English message values."""
import blue
import localization
from eve.client.script.ui.shared.neocom.journal import JournalWindow


def read_titles():
    if not (session.stationid or session.structureid):
        raise RuntimeError('Start docked')
    missions, _ = sm.GetService('journal').GetMyAgentJournalDetails()
    window = JournalWindow.Open()
    try:
        window.ShowAgentTab(0)
        titles = []
        for mission in missions:
            state, important, kind, title, agent_id = mission[:5]
            node = next((node for node in window.sr.scroll.GetNodes()
                         if getattr(node, 'agentID', None) == agent_id), None)
            localized = localization.GetByMessageID(title) if isinstance(title, (int, long)) else title
            english = localization.GetByMessageID(title, languageID='en-us') if isinstance(title, (int, long)) else title
            titles.append(dict(agentID=agent_id, missionState=state, titleID=title,
                               localized=unicode(localized), english=unicode(english),
                               cells=unicode(node.label).split('<t>') if node else []))
        return dict(pilot=session.charid, station=session.stationid,
                    language=localization.util.GetLanguageID(), titles=titles)
    finally:
        window.Close()


def inspect_english_column():
    if localization.util.GetLanguageID() == 'en-us':
        return None

    def snapshot(window):
        checkbox = window.sr.agentEnglishMissions
        return dict(checked=bool(checkbox.checked), label=unicode(checkbox.GetLabelText()),
                    headers=[unicode(header) for header in window.sr.scroll.sr.headers],
                    rows=[dict(agentID=node.agentID, cells=unicode(node.label).split('<t>'))
                          for node in window.sr.scroll.GetNodes() if getattr(node, 'agentID', None)])

    def wait_for_columns(window, expected):
        for attempt in xrange(40):
            if len(window.sr.scroll.sr.headers) == expected:
                return snapshot(window)
            blue.pyos.synchro.SleepWallclock(50)
        raise RuntimeError('The Journal never loaded %d columns' % expected)

    from eve.client.script.ui.shared.neocom.journal import ENGLISH_MISSIONS_SETTING
    saved = settings.user.localization.Get(ENGLISH_MISSIONS_SETTING, False)
    window = JournalWindow.Open()
    try:
        window.ShowAgentTab(0)
        window.sr.agentEnglishMissions.SetChecked(False)
        off = wait_for_columns(window, 5)
        window.sr.agentEnglishMissions.SetChecked(True)
        on = wait_for_columns(window, 6)
        window.Close()
        window = JournalWindow.Open()
        window.ShowAgentTab(0)
        reopened = wait_for_columns(window, 6)
        window.sr.agentEnglishMissions.SetChecked(False)
        return dict(off=off, on=on, reopened=reopened, cleared=wait_for_columns(window, 5))
    finally:
        window.Close()
        if saved:
            settings.user.localization.Set(ENGLISH_MISSIONS_SETTING, True)
        else:
            settings.user.localization.Delete(ENGLISH_MISSIONS_SETTING)


result = read_titles()
result['englishColumn'] = inspect_english_column()
