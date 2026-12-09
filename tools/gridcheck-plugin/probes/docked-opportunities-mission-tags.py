"""Measure native mission category chips and the Browse filters each opens."""
import blue
import localization
from metadata import get_content_tag_as_object
from carbonui import const as uiconst
from carbonui.control.chip import ContentTagChip
from carbonui.primitives.container import Container
from jobboard.client import get_agent_mission_job, get_job_board_service
from jobboard.client.features.agent_missions import AgentMissionsJobProvider
from jobboard.client.features.agent_missions.page import AgentMissionPage
from jobboard.client.ui.job_board_window import JobBoardWindow


def descendants(root):
    for child in getattr(root, 'children', ()):
        yield child
        for nested in descendants(child):
            yield nested


def observe():
    if session.stationid != 60000457 or JobBoardWindow.GetIfOpen():
        raise RuntimeError('Start at the staged station with Opportunities closed')
    service = get_job_board_service()
    provider = service.get_provider(AgentMissionsJobProvider.PROVIDER_ID)
    if provider is None:
        raise RuntimeError('Agent mission provider unavailable')
    enabled = provider._enabled
    host = Container(parent=uicore.layer.main, state=uiconst.UI_HIDDEN)
    try:
        if not enabled:
            provider._update_provider_state(True)
        provider.refresh_jobs()
        job = get_agent_mission_job(3017115)
        if job is None or job.content_id != 15553 or not job.is_offered:
            raise RuntimeError('Start with the staged pending storyline offer')
        page = AgentMissionPage(parent=host, job=job, show_related=False)
        chips = [node for node in descendants(page._header_container) if isinstance(node, ContentTagChip)]
        if not chips:
            raise RuntimeError('Native page has no category chips')
        labels = []
        for chip in chips:
            service.open_browse_page(keyword='fixture search')
            blue.pyos.synchro.SleepWallclock(350)
            chip.OnClick()
            blue.pyos.synchro.SleepWallclock(400)
            controller = JobBoardWindow.GetIfOpen()._controller
            filters = controller.page_controller
            tag = get_content_tag_as_object(chip._value)
            description = unicode(tag.description) if controller.page_id == "feature" else None
            labels.append(dict(tag=chip._value, text=unicode(chip._label.text), icon=chip._label.left > 0, description=description,
                               page=controller.page_id, selected=list(filters.content_tag_ids), keywords=list(filters.keywords)))
        return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                    contentID=job.content_id, state=job.state, chips=labels)
    finally:
        window = JobBoardWindow.GetIfOpen()
        if window:
            window.Close()
        host.Close()
        if not enabled:
            provider._update_provider_state(False)


result = observe()
