"""Measure the icon that the native classic Journal adds to the header."""
import re
from eve.client.script.ui.station.agents.agentDialogueUtil import GetMissionDetailsWindowHTML
from fsdBuiltData.common.iconIDs import GetIconFile


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    agent = 3012018
    mission = dict(missionNameID='Mission icon probe', briefingTextID='Projected briefing', contentID=15553,
                   missionImage='', expirationTime=None, missionState=1,
                   objectives=dict(missionState=1, completionStatus=0, missionTitleID='Mission icon probe',
                                   objectives=[], dungeons=[], locations=[], agentGift=[], normalRewards=[],
                                   loyaltyPoints=0, researchPoints=0, bonusRewards=[], collateral=[]))
    cases = []
    for icon_id in (16, 27413, 99999999, None):
        info = dict(mission)
        if icon_id is not None:
            info['iconID'] = icon_id
        html = GetMissionDetailsWindowHTML(info, agent)
        icon = re.search(r'<img src="icon:([^"]+)" width=(\d+) height=(\d+) align=(\w+) hspace=(\d+) vspace=(\d+)>', html)
        cases.append(dict(id=icon_id, file=GetIconFile(icon_id),
                          header=icon.groups() if icon else None, beforeTitle=bool(icon and icon.start() < html.index('id=mainheader'))))
    return dict(station=session.stationid, cases=cases)


result = observe()
