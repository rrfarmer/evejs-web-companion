"""Read the Journal's localized mission cells and their English message values."""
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


result = read_titles()
