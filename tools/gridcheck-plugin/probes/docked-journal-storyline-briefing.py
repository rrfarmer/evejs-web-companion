"""Inspect the docked Journal details for an existing, pending storyline offer."""
import blue
import localization
import re
from localization.settings.bilingualSettings import GetValue
from eve.client.script.ui.station.agents import agents as agents_module
from eve.client.script.ui.station.agents.agentDialogueUtil import GetAgentNameAndLevel, GetMissionDetailsWindowHTML


def observe():
    if not session.stationid:
        raise RuntimeError('Start docked at a station')
    rows, _ = sm.GetService('journal').GetMyAgentJournalDetails()
    pending = next((row for row in rows if row[0] == 1 and row[1] and row[4] == 3017115 and row[9] == 15553), None)
    if pending is None:
        raise RuntimeError('Start with the pending Materials For War Preparation offer')
    agent_id = pending[4]
    agents = sm.GetService('agents')
    original = agents_module.are_missions_in_job_board_available
    existing = agents.missionDetailsWindows.get(agent_id)
    if existing:
        raise RuntimeError('Close the existing mission details window')
    try:
        agents_module.are_missions_in_job_board_available = lambda: False
        mission = agents.GetMissionInfo(agent_id)
        if not mission:
            raise RuntimeError('No details for the pending storyline offer')
        agents.PopupMission(agent_id)
        window = None
        for _ in xrange(35):
            window = agents.missionDetailsWindows.get(agent_id)
            if window and window.agentID == agent_id:
                break
            blue.pyos.synchro.SleepWallclock(100)
        if not window:
            raise RuntimeError('Mission details failed to open')
        html = GetMissionDetailsWindowHTML(mission, agent_id)
        level = agents.GetAgentByID(agent_id).level
        return dict(language=localization.util.GetLanguageID(), pilot=session.charid, station=session.stationid,
                    agentID=agent_id, contentID=pending[9], titleID=pending[3], missionState=pending[0],
                    caption=unicode(window.GetCaption()), agentCell=unicode(GetAgentNameAndLevel(agent_id, level)),
                    bilingual=dict(highlight=GetValue('localizationHighlightImportant'), tooltip=GetValue('languageTooltip'), names=GetValue('localizationImportantNames')), fields=sorted(mission.keys()), html=unicode(html),
                    links=[dict(url=url, text=re.sub(r'<[^>]*>', '', label))
                           for url, label in re.findall(r'<a href=["\x27]?([^"\x27\s>]+)["\x27]?>(.*?)</a>', html, re.I | re.S)])
    finally:
        agents_module.are_missions_in_job_board_available = original
        window = agents.missionDetailsWindows.get(agent_id)
        if window:
            window.Close()


result = observe()
