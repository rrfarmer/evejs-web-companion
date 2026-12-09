"""Observe storyline turn-in controls and, with explicit fixture opt-in, hand in the staged ore."""
import blue
import localization
from eve.common.lib import appConst
from eve.client.script.ui.station.agents.agentDialogueWindow import LABEL_BY_BUTTON_TYPE


def observe(complete_fixture=False):
    agent_id, content_id = 3017115, 15553
    if session.charid != 140000006 or session.stationid != 60000457:
        raise RuntimeError('Start on the disposable native pilot at the storyline agent station')
    agents = sm.GetService('agents')
    journal = sm.GetService('journal')
    inv_cache = sm.GetService('invCache')
    account = sm.RemoteSvc('account')

    def matching_rows():
        return [row for row in journal.GetMyAgentJournalDetails()[0]
                if row[4] == agent_id and row[9] == content_id]

    def quantity():
        hangar = inv_cache.GetInventory(appConst.containerHangar)
        return sum(item.stacksize for item in hangar.List(appConst.flagHangar) if item.typeID == 1230)

    initial = matching_rows()
    initial_ore = quantity()
    if len(initial) != 1 or initial[0][0] != 2 or initial_ore != 1013:
        raise RuntimeError('Expected one accepted storyline with the staged ore at the destination')
    initial_balance = account.GetCashBalance()
    if agents.agentDialogWindows.get(agent_id) and not agents.agentDialogWindows[agent_id].destroyed:
        raise RuntimeError('Close the existing agent conversation')
    try:
        agents.OpenDialogueWindow(agent_id)
        window = agents.agentDialogWindows.get(agent_id)
        if not window or window.destroyed:
            raise RuntimeError('Storyline conversation did not open')
        (_, actions), _ = window.GetAgentMoniker().DoAction()
        action = next((action_id for action_id, kind in actions
                       if kind == appConst.agentDialogueButtonComplete), None)
        controls = [unicode(button.label) for button in window.buttonGroup.buttons]
        label = localization.GetByLabel(LABEL_BY_BUTTON_TYPE[appConst.agentDialogueButtonComplete])
        if complete_fixture:
            if action is None or label not in controls:
                raise RuntimeError('No visible in-person Complete Mission control')
            agents.DoAction(agent_id, action)
        remaining = matching_rows()
        for _ in xrange(50):
            if not complete_fixture or not remaining:
                break
            blue.pyos.synchro.SleepWallclock(100)
            remaining = matching_rows()
        inv_cache.InvalidateLocationCache(session.stationid)
        final_ore = quantity()
        final_balance = account.GetCashBalance()
        return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                    agentID=agent_id, contentID=content_id, titleID=initial[0][3], beforeState=initial[0][0],
                    completeAction=action, controls=controls, remainingRows=len(remaining),
                    oreBefore=initial_ore, oreAfter=final_ore,
                    balanceBefore=initial_balance, balanceAfter=final_balance)
    finally:
        window = agents.agentDialogWindows.get(agent_id)
        if window and not window.destroyed:
            window.Close()


result = observe(globals().get('complete_staged_storyline', False))
