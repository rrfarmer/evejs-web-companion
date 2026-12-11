"""Read classic objective appendix text from the native mission renderer."""
import re
from carbon.common.script.util.commonutils import StripTags
from eve.client.script.ui.station.agents.agentDialogueUtil import GetMissionObjectiveHTML


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    agent = 3012018
    data = dict(missionState=1, completionStatus=0, missionTitleID='Objective heading', contentID=None,
                objectives=[], dungeons=[], locations=[], agentGift=[], normalRewards=[], loyaltyPoints=0,
                researchPoints=0, bonusRewards=[], collateral=[])
    important = ('UI/Journal/JournalWindow/Agents/ImportantMission', {'missionType': ('UI/Agents/MissionTypes/Encounter', {})})
    cases = []
    for step, pair in (('absent', None), ('numeric', (58355, 58355)),
                       ('literal', ('Extra instructions', 'Return when ready.')),
                       ('nested', (('UI/Agents/AgentEntryNameAndLevel', {'ownerID': 3013471, 'level': 3}),
                                   ('UI/Opportunities/ChatLinkLabel', {'title': important})))):
        payload = dict(data)
        if pair is not None:
            payload['missionExtra'] = pair
        html = GetMissionObjectiveHTML(agent, payload)
        paragraphs = re.findall(r'<span id=subheader>((?:(?!</span>).)*)</span>\s*<div id=basetext>(.*?)</div>', html, re.S)
        extra = [StripTags(value).strip() for value in paragraphs[-1]] if paragraphs else None
        cases.append(dict(step=step, extra=extra))
    return dict(station=session.stationid, cases=cases)


result = observe()
