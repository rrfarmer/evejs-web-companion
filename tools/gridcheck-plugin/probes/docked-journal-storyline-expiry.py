"""Measure native notification and Journal refresh across a pending storyline deadline."""
import blue
import localization
from eve.client.script.ui.shared.neocom.journal import JournalWindow


class OfferExpiryObserver(object):
    __notifyevents__ = ['OnAgentMissionChange']

    def __init__(self, agent_id):
        self.agent_id = agent_id
        self.events = []

    def OnAgentMissionChange(self, state, agent_id):
        if agent_id == self.agent_id:
            self.events.append((unicode(state), blue.os.GetWallclockTime()))


def observe():
    live_agent, stale_agent = 3017115, 3018699
    if session.charid != 140000006 or session.stationid != 60000457:
        raise RuntimeError('Start on the disposable native pilot at the storyline station')
    journal = sm.GetService('journal')
    agents = sm.GetService('agents')
    observer = OfferExpiryObserver(live_agent)
    sm.RegisterNotify(observer)
    window = JournalWindow.Open()

    def journal_rows():
        return {row[4]: row for row in journal.GetMyAgentJournalDetails()[0] if row[9] == 15553}

    def rendered_agents():
        return sorted(node.agentID for node in window.sr.scroll.GetNodes()
                      if getattr(node, 'agentID', None) is not None)

    try:
        window.ShowAgentTab(0)
        before = journal_rows()
        opened = blue.os.GetWallclockTime()
        live = before.get(live_agent)
        if not live or live[0] != 1 or stale_agent in before or live[5] <= opened:
            raise RuntimeError('Expected a live offer and no stale offer at the first Journal read')
        if live_agent not in rendered_agents():
            raise RuntimeError('The native Journal did not render the live offer')
        deadline = live[5] + 8 * 10000000
        while not observer.events and blue.os.GetWallclockTime() < deadline:
            blue.pyos.synchro.SleepWallclock(150)
        visible_on_event = live_agent in rendered_agents()
        event = observer.events[0] if observer.events else (None, None)
        if event[0] != 'offer_expired':
            raise RuntimeError('Expected the expiry notification without rereading the Journal')
        window.ShowAgentTab(0)
        after = journal_rows()
        return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                    liveAgent=live_agent, staleAgent=stale_agent, contentID=live[9], titleID=live[3],
                    beforeState=live[0], deadline=str(live[5]), opened=str(opened), notice=event[0],
                    noticeAt=str(event[1]), visibleOnNotice=visible_on_event,
                    remaining=[agent_id for agent_id in (live_agent, stale_agent) if agent_id in after],
                    liveDetailsGone=not agents.GetMissionInfo(live_agent),
                    staleDetailsGone=not agents.GetMissionInfo(stale_agent))
    finally:
        window.Close()
        sm.UnregisterNotify(observer)


result = observe()
