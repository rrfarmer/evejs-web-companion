"""Read the agent and corporation cards made by the native Opportunities mission page."""
import blue
import localization
import re
from carbonui import const as uiconst
from carbonui.control.contextMenu.menuDataFactory import CreateMenuDataFromRawTuples
from carbonui.primitives.container import Container
from eve.client.script.ui.control.eveIcon import OwnerIcon
from eveui.icon.character_portrait import CharacterPortrait
from jobboard.client import get_agent_mission_job, get_job_board_service
from jobboard.client.features.agent_missions import AgentMissionsJobProvider
from jobboard.client.features.agent_missions.page import AgentMissionPage


def descendants(root):
    for child in getattr(root, 'children', ()):
        yield child
        for nested in descendants(child):
            yield nested


def menu_rows(raw_menu):
    menu = CreateMenuDataFromRawTuples(raw_menu)
    return [dict(path=row.GetLabelPath(), text=unicode(row.GetText()))
            for row in menu.GetEntries() if row is not None] if menu else []


def observe():
    agent_id = 3017115
    if session.stationid != 60000457:
        raise RuntimeError('Start docked at the staged Niyabainen station')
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
        if job is None or job.content_id != 15553:
            raise RuntimeError('Opportunities did not return the staged offer')
        page = AgentMissionPage(parent=host, job=job, show_related=False)
        blue.pyos.synchro.SleepWallclock(1000)
        cards = {}
        images = {}
        for node in descendants(page):
            if isinstance(node, CharacterPortrait) and node.character_id == job.agent_id:
                images[job.agent_id] = (node, node)
            elif isinstance(node, OwnerIcon) and node.ownerID == job.agent_corporation_id:
                images[job.agent_corporation_id] = (node, node.icon)
            markup = getattr(node, 'text', None)
            if not isinstance(markup, basestring):
                continue
            match = re.search(r'<a href="(showinfo:\d+//(\d+))">(.*?)</a>', markup, re.S)
            if match and int(match.group(2)) in (job.agent_id, job.agent_corporation_id):
                url = match.group(1)
                previous = node._mouseOverUrl
                try:
                    node._mouseOverUrl = url
                    cards[int(match.group(2))] = dict(url=url, markup=unicode(markup),
                                                       name=re.sub(r'<[^>]*>', '', match.group(3)), nameMenu=menu_rows(node.GetMenu()))
                finally:
                    node._mouseOverUrl = previous
        if job.agent_id not in cards or job.agent_corporation_id not in cards:
            raise RuntimeError('The page did not construct both owner links')
        for owner_id, card in cards.items():
            if owner_id not in images:
                raise RuntimeError('The page did not construct both owner images')
            control, image = images[owner_id]
            card['picture'] = unicode(image.texturePath)
            card['pictureSize'] = [control.width, control.height]
            card['pictureMenu'] = menu_rows(control.GetMenu())
        return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                    contentID=job.content_id, agentID=job.agent_id, corporationID=job.agent_corporation_id,
                    factionID=job.agent_faction_id, corpRole=str(session.corprole),
                    agent=cards[job.agent_id], corporation=cards[job.agent_corporation_id])
    finally:
        host.Close()
        if not enabled:
            provider._update_provider_state(False)


result = observe()
