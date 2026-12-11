"""Capture classic Journal title and briefing text from native message arguments."""
import re
from carbon.common.script.util.commonutils import StripTags
from eve.client.script.ui.station.agents.agentDialogueUtil import GetMissionDetailsWindowHTML


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    agent = 3012018
    encounter = ('UI/Agents/MissionTypes/Encounter', {})
    important = ('UI/Journal/JournalWindow/Agents/ImportantMission', {'missionType': encounter})
    fixtures = [
        ('plain', 'Literal mission title', 'Literal mission briefing'),
        ('number', 58355, 'Numeric title briefing'),
        ('label', ('UI/Agents/AgentEntryNameAndLevel', {'ownerID': agent, 'level': 2}),
         ('UI/Agents/AgentEntryNameAndLevel', {'ownerID': 3013471, 'level': 3})),
        ('nested', important, ('UI/Opportunities/ChatLinkLabel', {'title': important})),
    ]
    cases = []
    for step, title, briefing in fixtures:
        mission = dict(missionNameID=title, briefingTextID=briefing, contentID=None, missionImage='',
                       expirationTime=None, missionState=1,
                       objectives=dict(missionState=1, completionStatus=0, missionTitleID='Objective heading',
                                       objectives=[], dungeons=[], locations=[], agentGift=[], normalRewards=[],
                                       loyaltyPoints=0, researchPoints=0, bonusRewards=[], collateral=[]))
        html = GetMissionDetailsWindowHTML(mission, agent)
        rendered_title = re.search(r'<span id=mainheader>(.*?)</span><br>', html, re.S).group(1)
        rendered_brief = re.search(r'<div id=basetext>(.*?)</div>', html, re.S).group(1)
        cases.append(dict(step=step, title=StripTags(rendered_title).strip(), briefing=StripTags(rendered_brief).strip()))
    return dict(station=session.stationid, cases=cases)


result = observe()
