"""Read the native Opportunities description of the staged pending storyline offer."""
import carbonui.text.styles
import localization
import re
from carbonui import const as uiconst
from carbonui.primitives.container import Container
from jobboard.client import get_agent_mission_job, get_job_board_service
from jobboard.client.features.agent_missions import AgentMissionsJobProvider


def observe():
    agent_id = 3017115
    if session.stationid != 60000457:
        raise RuntimeError('Start docked at the staged Niyabainen station')
    rows, _ = sm.GetService('journal').GetMyAgentJournalDetails()
    offer = next((row for row in rows if row[0] == 1 and row[3] == 58355 and row[4] == agent_id and row[9] == 15553), None)
    if offer is None:
        raise RuntimeError('Start with the pending Materials For War Preparation offer')
    provider = get_job_board_service().get_provider(AgentMissionsJobProvider.PROVIDER_ID)
    if provider is None:
        raise RuntimeError('Opportunities mission provider unavailable')
    enabled = provider._enabled
    host = Container(parent=uicore.layer.main, state=uiconst.UI_HIDDEN)
    try:
        if not enabled:
            provider._update_provider_state(True)
        provider.refresh_jobs()
        job = get_agent_mission_job(agent_id)
        if job is None or job.content_id != offer[9]:
            raise RuntimeError('Opportunities did not return the staged offer')
        offered = job._agent_mission.get_message_id('messages.mission.offered.agentsays')
        briefing = job._agent_mission.get_message_id('messages.mission.briefing')
        body = carbonui.text.styles.TextBody(parent=host, text=job.description)
        markup = unicode(body.text)
        if not markup:
            raise RuntimeError('Opportunities description is empty')
        hints = [dict(hint=hint, name=name) for hint, name in re.findall(r'<localized hint="([^"]+)">([^<]+)', markup)]
        return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                    titleID=offer[3], contentID=job.content_id, state=offer[0], offeredMessageID=offered,
                    briefingMessageID=briefing, markup=markup, hints=hints)
    finally:
        host.Close()
        if not enabled:
            provider._update_provider_state(False)


result = observe()
