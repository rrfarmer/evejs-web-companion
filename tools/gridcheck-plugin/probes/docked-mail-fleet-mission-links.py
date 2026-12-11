"""Capture native read-only mail fleet mission link targets and hints."""
from carbonui.control.link import Link
from eve.client.script.ui.control.eveEditPlainText import EditPlainText
from eve.client.script.ui.station.agents import agents as agents_module
from eveagent.client import format_fleet_mission_url


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    agents = sm.GetService('agents')
    job_board = agents._PopupMissionInJobBoard
    journal = agents._PopupMissionJournalWindow
    allowed = agents_module.is_job_board_available
    missions_available = agents_module.are_missions_in_job_board_available
    editor = EditPlainText(parent=uicore.layer.main, width=420, height=150, readonly=True)
    cases, opened = [], []
    try:
        agents._PopupMissionInJobBoard = lambda agent, owner: opened.append(['jobBoard', agent, owner])
        agents._PopupMissionJournalWindow = lambda agent, owner, content: opened.append(['journal', agent, owner])
        agents_module.is_job_board_available = lambda: True
        for mode in (True, False):
            agents_module.are_missions_in_job_board_available = lambda: mode
            for agent, owner in ((3012018, session.charid), (3016815, 140000006)):
                url = format_fleet_mission_url(agent, owner)
                editor.SetValue('<a href="%s">Mission Journal</a>' % url)
                link = Link(parent=editor)
                try:
                    link.url = url
                    link.linkText = 'Mission Journal'
                    link.ClickLink(link, url)
                    drag = link.GetDragData()[0]
                    cases.append(dict(url=url, text=drag.displayText, drag=drag.url,
                                      hint=link.GetStandardLinkHint(url), opened=opened[-1]))
                finally:
                    link.Close()
        return dict(station=session.stationid, pilot=session.charid, cases=cases)
    finally:
        agents._PopupMissionInJobBoard = job_board
        agents._PopupMissionJournalWindow = journal
        agents_module.is_job_board_available = allowed
        agents_module.are_missions_in_job_board_available = missions_available
        editor.Close()


result = observe()
