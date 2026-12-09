"""Read the rendered cargo and destination links for a live Opportunities mission."""
import blue
import localization
import re
from agentinteraction.objectivestep import ObjectiveStep
from carbonui import const as uiconst
from carbonui.control.contextMenu.menuDataFactory import CreateMenuDataFromRawTuples
from carbonui.primitives.container import Container
from evemissions.client.mission import Mission
from evemissions.client.objectives import CargoObjective, DropOffObjective
from jobboard.client import get_agent_mission_job, get_job_board_service, open_mission
from jobboard.client.features.agent_missions import AgentMissionsJobProvider
from jobboard.client.features.agent_missions.page import Objectives
from jobboard.client.ui.job_board_window import JobBoardWindow


def descendants(root):
    for child in getattr(root, 'children', ()):
        yield child
        for descendant in descendants(child):
            yield descendant


def destination_menu(label, url, hint):
    previous_url = label._mouseOverUrl
    previous_hint = label.hint
    try:
        label._mouseOverUrl = url
        label.hint = hint
        menu = CreateMenuDataFromRawTuples(label.GetMenu())
        return [dict(path=entry.GetLabelPath(), text=unicode(entry.GetText())) if entry else None
                for entry in menu.GetEntries()] if menu else []
    finally:
        label._mouseOverUrl = previous_url
        label.hint = previous_hint


def cargo_label(root, offer, surface):
    reading = None
    destination = None
    for node in descendants(root):
        if not isinstance(node, ObjectiveStep):
            continue
        if isinstance(node.step, CargoObjective) and node.step.type_id == 1230:
            rendered = unicode(node.text_label.text)
            reading = dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                           titleID=offer[3], typeID=node.step.type_id, quantity=node.step.quantity, volume=node.step.volume,
                           surface=surface, url=node.text.url, markup=rendered, text=re.sub(r'<[^>]*>', '', rendered))
        elif isinstance(node.step, DropOffObjective):
            markup = unicode(node.text_label.text)
            match = re.search(r'<a\s+href=["\x27]?(showinfo:[^"\x27\s>]+)["\x27]?>(.*?)</a>', markup, re.I | re.S)
            info = node.step.location
            if match:
                hint = re.search(r'<localized hint="([^"]+)">', match.group(2))
                destination = dict(markup=markup, url=match.group(1), linkMarkup=match.group(2),
                                   text=re.sub(r'<[^>]*>', '', match.group(2)), where=unicode(node.title_right),
                                   locationID=info['locationID'], solarSystemID=info['solarsystemID'], typeID=info['typeID'],
                                   menu=destination_menu(node.text_label, match.group(1), hint.group(1) if hint else None))
    if reading is not None and destination is not None:
        reading['destination'] = destination
        return reading
    return None


def measure_objectives_component(offer):
    info = sm.GetService('agents').GetMissionInfo(offer[4])
    mission = Mission(mission_id=offer[9], agent_id=offer[4], state=offer[0])
    mission.update_objective_info(info['objectives'])
    host = Container(parent=uicore.layer.main, state=uiconst.UI_HIDDEN)
    try:
        Objectives(parent=host, objectives=mission.objectives, objectives_type=mission.objectives_type)
        reading = cargo_label(host, offer, 'opportunities-objectives')
        if reading is None:
            raise RuntimeError('No cargo label in the native Opportunities objectives component')
        return reading
    finally:
        host.Close()


def observe():
    if not session.stationid:
        raise RuntimeError('Start docked at a station')
    agent_id = 3017115
    rows, _ = sm.GetService('journal').GetMyAgentJournalDetails()
    offer = next((row for row in rows if row[0] == 1 and row[3] == 58355 and row[4] == agent_id), None)
    if offer is None:
        raise RuntimeError('Start with the pending Materials For War Preparation offer')
    if JobBoardWindow.GetIfOpen():
        raise RuntimeError('Close the existing Opportunities window')
    provider = get_job_board_service().get_provider(AgentMissionsJobProvider.PROVIDER_ID)
    if provider is None:
        return measure_objectives_component(offer)
    enabled = provider._enabled
    try:
        if not enabled:
            provider._update_provider_state(True)
        provider.refresh_jobs()
        job = get_agent_mission_job(agent_id)
        if job is not None:
            open_mission(agent_id)
            for _ in xrange(35):
                window = JobBoardWindow.GetIfOpen()
                if window:
                    reading = cargo_label(window, offer, 'opportunities-window')
                    if reading is not None:
                        return reading
                blue.pyos.synchro.SleepWallclock(100)
        return measure_objectives_component(offer)
    finally:
        window = JobBoardWindow.GetIfOpen()
        if window:
            window.Close()
        if not enabled:
            provider._update_provider_state(False)


result = observe()
