"""Measure the native epic-arc faction label, menu, and Show Info target."""
import blue
import localization
from carbonui import const as uiconst
from carbonui.primitives.container import Container
from carbonui.control.contextMenu.menuDataFactory import CreateMenuDataFromRawTuples
from evelink.client import faction_link
from eve.client.script.ui.shared.info.infoWindow import InfoWindow
from eve.common.lib import appConst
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
        def read(job):
            page = EpicArcPage(parent=host, job=job, show_related=False)
            blue.pyos.synchro.SleepWallclock(550)
            link = faction_link(job.faction_id)
            label = next(node for node in descendants(page) if hasattr(node, 'text') and link.url in unicode(node.text))
            label._mouseOverUrl = link.url
            label._dragLinkData = (link.text, link.url)
            drag = label.GetDragData()[0]
            raw_menu = label.GetMenu()
            menu = raw_menu if hasattr(raw_menu, 'GetEntries') else CreateMenuDataFromRawTuples(raw_menu)
            menu_labels = [unicode(row.GetText()) for row in menu.GetEntries() if row is not None]
            links = sm.GetService('link')
            links.resolve(link.url, link.text)
            blue.pyos.synchro.SleepWallclock(800)
            window = next((win for win in uicore.registry.GetWindowsByClass(InfoWindow)
                           if win.info_content.item_id == job.faction_id), None)
            result = dict(arc=job.content_id, faction=job.faction_id, url=unicode(link.url), text=unicode(link.text),
                          markup=unicode(label.text), hint=unicode(links.get_hint(link.url)), menu=menu_labels,
                          dragUrl=unicode(drag.url), dragText=unicode(drag.displayText),
                          infoType=window.info_content.type_id if window else None, infoTarget=window.info_content.item_id if window else None)
            if window:
                window.Close()
            page.Close()
            return result

        ore_arc = providers[1].get_job('epic_arcs:128')
        return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                    corporation=session.corpid, alliance=session.allianceid, sisters=read(arc), ore=read(ore_arc))

    finally:
        host.Close()
        board = JobBoardWindow.GetIfOpen()
        if board:
            board.Close()
        for provider, was_enabled in zip(providers, enabled):
            if not was_enabled:
                provider._update_provider_state(False)


result = observe()
