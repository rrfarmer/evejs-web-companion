"""Inspect the agent controls for the staged Materials For War Preparation offer."""
import blue
import localization
from eve.common.lib import appConst
from eve.client.script.ui.station.agents.agentDialogueWindow import LABEL_BY_BUTTON_TYPE


def observe(accept_fixture=False):
    agent_id = 3017115
    agents = sm.GetService('agents')
    journal = sm.GetService('journal')

    def read_row():
        return next((row for row in journal.GetMyAgentJournalDetails()[0]
                     if row[4] == agent_id and row[9] == 15553), None)

    def controls(window):
        return [unicode(button.label) for button in window.buttonGroup.buttons]

    before = read_row()
    if session.charid != 140000006 or session.stationid != 60003760 or not before or before[0] != 1:
        raise RuntimeError('Start on the staged observer docked in Jita with the pending storyline offer')
    if agents.agentDialogWindows.get(agent_id) and not agents.agentDialogWindows[agent_id].destroyed:
        raise RuntimeError('Close the existing agent conversation')
    try:
        agents.OpenDialogueWindow(agent_id)
        window = agents.agentDialogWindows.get(agent_id)
        if not window or window.destroyed:
            raise RuntimeError('Storyline conversation did not open')
        moniker = window.GetAgentMoniker()
        (_, actions), _ = moniker.DoAction()
        accept = next((action_id for action_id, button_type in actions
                       if button_type in (appConst.agentDialogueButtonAccept, appConst.agentDialogueButtonAcceptRemotely)), None)
        labels = controls(window)
        if accept_fixture:
            accept_labels = [localization.GetByLabel(LABEL_BY_BUTTON_TYPE[button_type])
                             for action_id, button_type in actions if action_id == accept]
            if accept is None or not any(label in labels for label in accept_labels):
                raise RuntimeError('No visible Accept action for the staged offer')
            agents.DoAction(agent_id, accept)
        current = read_row()
        for _ in xrange(40):
            if not accept_fixture or current and current[0] == 2:
                break
            blue.pyos.synchro.SleepWallclock(100)
            current = read_row()
        mission = agents.GetMissionInfo(agent_id)
        return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                    agentID=agent_id, contentID=before[9], titleID=before[3], beforeState=before[0],
                    state=current[0] if current else None, accept=accept, controls=labels, afterControls=controls(window),
                    detailsState=mission['missionState'] if mission else None,
                    detailsContentID=mission['contentID'] if mission else None)
    finally:
        window = agents.agentDialogWindows.get(agent_id)
        if window and not window.destroyed:
            window.Close()


result = observe(globals().get('accept_staged_storyline', False))
