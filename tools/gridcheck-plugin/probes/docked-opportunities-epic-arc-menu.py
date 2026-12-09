"""Measure the native epic-arc title and card context menus."""
import blue
import localization
from carbonui import const as uiconst
from carbonui.primitives.container import Container
from eve.common.lib import appConst
from jobboard.client import get_agent_mission_job, get_job_board_service
from jobboard.client.features.agent_missions import AgentMissionsJobProvider
from jobboard.client.features.epic_arcs.page import EpicArcPage
from jobboard.client.features.epic_arcs.provider import EpicArcsProvider


def read(menu, descend=True):
    rows = []
    for entry in menu.GetEntries():
        if entry is None:
            continue
        label = unicode(entry.GetText())
        if label in ('QA', 'GM / WM Extras'):
            continue
        sub = entry.GetSubMenuData() if descend and entry.HasSubMenuData() else None
        rows.append(dict(text=label, sub=read(sub, False) if sub else []))
    return rows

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
            (_, actions), _ = agent.DoAction(request)
        for provider in providers:
            if not provider._enabled:
                provider._update_provider_state(True)
            provider.refresh_jobs()
        mission = get_agent_mission_job(3019356)
        arc = providers[1].get_job(mission.epic_arc_job_id)
        if not arc or arc.content_id != 29:
            raise RuntimeError('Expected the native Blood-Stained Stars job')
        page = EpicArcPage(parent=host, job=arc, show_related=False)
        card = arc.construct_card(parent=host)
        blue.pyos.synchro.SleepWallclock(600)
        before = read(page._header_container.GetMenu())
        before_card = read(card.GetMenu())
        accept = next((action_id for action_id, kind in actions
                       if kind == appConst.agentDialogueButtonAccept), None)
        if accept is None:
            raise RuntimeError('Start with the offered first epic-arc mission')
        agent.DoAction(accept)
        active = []
        for unused in xrange(30):
            blue.pyos.synchro.SleepWallclock(200)
            providers[1].refresh_jobs()
            started = providers[1].get_job(arc.job_id)
            if started and started.is_active:
                active = read(started.get_menu())
                break
        if not active:
            raise RuntimeError('Accepting the offer did not produce an active arc')
        return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                    arc=arc.content_id, before=before, beforeCard=before_card, active=active)
    finally:
        host.Close()
        for provider, was_enabled in zip(providers, enabled):
            if not was_enabled:
                provider._update_provider_state(False)


result = observe()
