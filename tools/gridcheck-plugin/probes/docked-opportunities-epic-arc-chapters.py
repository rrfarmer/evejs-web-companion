"""Measure the native epic-arc chapter disclosure and mission sequence."""
import blue
import localization
from carbonui import const as uiconst
from carbonui.primitives.container import Container
from eve.common.lib import appConst
from eve.client.script.ui.shared.epicArcs.epicArcChapterCont import EpicArcChapters, EpicArcMissionEntry
from jobboard.client import get_agent_mission_job, get_job_board_service
from jobboard.client.features.agent_missions import AgentMissionsJobProvider
from jobboard.client.features.epic_arcs.page import EpicArcPage
from jobboard.client.features.epic_arcs.provider import EpicArcsProvider
from jobboard.client.ui.job_board_window import JobBoardWindow


def descendants(root):
    for child in getattr(root, 'children', ()):
        yield child
        for nested in descendants(child):
            yield nested


def observe():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the staged Sister Alitura fixture')
    service = get_job_board_service()
    providers = [service.get_provider(cls.PROVIDER_ID) for cls in (AgentMissionsJobProvider, EpicArcsProvider)]
    enabled = [provider._enabled for provider in providers]
    host = Container(parent=uicore.layer.main, state=uiconst.UI_HIDDEN)
    try:
        agent = sm.GetService('agents').GetAgentMoniker(3019356)
        (_, actions), _ = agent.DoAction(None)
        request = next((action_id for action_id, kind in actions
                        if kind == appConst.agentDialogueButtonRequestMission), None)
        if request is not None:
            agent.DoAction(request)
        for provider in providers:
            if not provider._enabled:
                provider._update_provider_state(True)
            provider.refresh_jobs()
        mission = get_agent_mission_job(3019356)
        arc = providers[1].get_job(mission.epic_arc_job_id)
        if not arc or arc.content_id != 29:
            raise RuntimeError('Expected the native Blood-Stained Stars job')
        arc_page = EpicArcPage(parent=host, job=arc, show_related=False)
        blue.pyos.synchro.SleepWallclock(700)
        chapters = next(node for node in descendants(arc_page) if isinstance(node, EpicArcChapters))
        def header(chapter_id):
            return chapters._chapterContainers[chapter_id].parent.children[0]

        def open_ids():
            return [chapter_id for chapter_id in chapters._chapterIDs
                    if not chapters._chapterContainers[chapter_id].isCollapsed]

        rows = []
        for chapter_id in chapters._chapterIDs:
            container = chapters._chapterContainers[chapter_id]
            entries = [node.missionNode for node in container.children if isinstance(node, EpicArcMissionEntry)]
            rows.append(dict(chapter=chapter_id, label=unicode(next(node.text for node in header(chapter_id).children
                                                                  if hasattr(node, 'text'))),
                             missions=[dict(id=node.missionID, active=node.IsActive(), offered=node.IsOffered(),
                                            name=unicode(node.GetName()) if node.IsOffered() else None)
                                       for node in entries]))
        initial = open_ids()
        other = next(chapter_id for chapter_id in chapters._chapterIDs if chapter_id != chapters._currentChapterID)
        header(other).OnClick()
        blue.pyos.synchro.SleepWallclock(550)
        opened = open_ids()
        header(other).OnClick()
        blue.pyos.synchro.SleepWallclock(550)
        closed = open_ids()
        return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                    arc=arc.content_id, mission=mission.content_id, rows=rows, initial=initial,
                    opened=opened, closed=closed)

    finally:
        host.Close()
        board = JobBoardWindow.GetIfOpen()
        if board:
            board.Close()
        for provider, was_enabled in zip(providers, enabled):
            if not was_enabled:
                provider._update_provider_state(False)


result = observe()
