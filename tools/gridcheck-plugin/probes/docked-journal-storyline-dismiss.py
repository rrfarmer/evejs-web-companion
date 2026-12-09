"""Read storyline offer dismissal controls on the two-offer fixture."""
import blue
import localization
import uthread
from carbonui import uiconst
from eve.common.lib import appConst
from eve.client.script.ui.shared.neocom.journal import JournalWindow
from eve.client.script.ui.station.agents.agentDialogueWindow import LABEL_BY_BUTTON_TYPE


def observe(fixture_remove_agent, dismiss_fixture=False):
    agents = sm.GetService('agents')
    journal = sm.GetService('journal')
    decline_agent = 3017115
    if session.charid != 140000006 or session.stationid != 60000457:
        raise RuntimeError('Start on the disposable native pilot at the storyline agent station')

    def rows():
        return {row[4]: row[0] for row in journal.GetMyAgentJournalDetails()[0]
                if row[9] == 15553 and row[4] in (decline_agent, fixture_remove_agent)}

    def wait_absent(agent_id):
        for _ in xrange(40):
            if agent_id not in rows():
                return True
            blue.pyos.synchro.SleepWallclock(100)
        return False

    def answer_decline(action_id, answer):
        if uicore.registry.GetModalWindow():
            raise RuntimeError('Close the existing modal before trying Decline')
        uthread.new(agents.DoAction, decline_agent, action_id)
        for _ in xrange(80):
            modal = uicore.registry.GetModalWindow()
            if modal:
                caption = unicode(modal.GetCaption())
                names = ('yes_dialog_button', 'no_dialog_button')
                buttons = [modal.FindChild(name) for name in names]
                labels = [unicode(button.label) for button in buttons if button]
                modal.SetModalResult(answer)
                for _ in xrange(40):
                    if not agents.isExecutingAgentAction:
                        break
                    blue.pyos.synchro.SleepWallclock(100)
                return dict(caption=caption, labels=labels)
            blue.pyos.synchro.SleepWallclock(100)
        raise RuntimeError('The native Decline prompt did not open')

    before = rows()
    if before != {decline_agent: 1, fixture_remove_agent: 1}:
        raise RuntimeError('Expected two staged pending storyline offers')
    window = JournalWindow.Open()
    try:
        window.ShowAgentTab(0)
        panel = None
        for _ in xrange(40):
            node = next((node for node in window.sr.scroll.GetNodes()
                         if getattr(node, 'agentID', None) == fixture_remove_agent), None)
            panel = node.panel if node else None
            if panel:
                break
            blue.pyos.synchro.SleepWallclock(100)
        if not panel:
            raise RuntimeError('The staged Remove Offer row is hidden')
        remove_label = localization.GetByLabel('UI/Agents/Commands/RemoveOffer')
        remove = next((entry[1] for entry in panel.GetMenu() if entry[0].GetText() == remove_label), None)
        if not remove:
            raise RuntimeError('Remove Offer was missing from the native menu')
        if dismiss_fixture:
            remove()
        removed = wait_absent(fixture_remove_agent) if dismiss_fixture else False

        agents.OpenDialogueWindow(decline_agent)
        conversation = agents.agentDialogWindows[decline_agent]
        (_, actions), _ = conversation.GetAgentMoniker().DoAction()
        visible = [unicode(button.label) for button in conversation.buttonGroup.buttons]
        action_by_kind = {kind: action_id for action_id, kind in actions if type(kind) is int}
        decline = appConst.agentDialogueButtonDecline
        defer = appConst.agentDialogueButtonDefer
        if not all(kind in action_by_kind and localization.GetByLabel(LABEL_BY_BUTTON_TYPE[kind]) in visible
                   for kind in (decline, defer)):
            raise RuntimeError('Decline and Defer must be visible before testing those actions')
        if dismiss_fixture:
            agents.DoAction(decline_agent, action_by_kind[defer])
        deferred = rows().get(decline_agent)
        canceled_state = None
        prompts = []
        if dismiss_fixture:
            agents.OpenDialogueWindow(decline_agent)
            prompts.append(answer_decline(action_by_kind[decline], uiconst.ID_NO))
            canceled_state = rows().get(decline_agent)
            prompts.append(answer_decline(action_by_kind[decline], uiconst.ID_YES))
        declined = wait_absent(decline_agent) if dismiss_fixture else False
        return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                    removeAgent=fixture_remove_agent, declineAgent=decline_agent, removeLabel=unicode(remove_label),
                    controls=visible, deferredState=deferred, canceledState=canceled_state, prompts=prompts, removed=removed, declined=declined,
                    detailsGone=not agents.GetMissionInfo(fixture_remove_agent) and not agents.GetMissionInfo(decline_agent),
                    remaining=len(rows()))
    finally:
        window.Close()
        conversation = agents.agentDialogWindows.get(decline_agent)
        if conversation and not conversation.destroyed:
            conversation.Close()


result = observe(globals().get('storyline_remove_agent', 3018699), globals().get('dismiss_staged_storyline', False))
