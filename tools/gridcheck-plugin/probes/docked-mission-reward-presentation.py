"""Measure native reward icons and timed bonus captions in mission objectives."""
import re
from carbon.common.script.util.commonutils import StripTags
from eve.client.script.ui.control.eveIcon import Icon
from eve.client.script.ui.station.agents.agentDialogueUtil import GetMissionObjectiveHTML


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    data = dict(missionState=1, completionStatus=0, missionTitleID='Reward mission', contentID=None,
                objectives=[], dungeons=[], locations=[], agentGift=[], normalRewards=[(29, 65000, None)],
                loyaltyPoints=0, researchPoints=12.5, bonusRewards=[(0, 29, 80000, None, 120),
                (72000000000L, 34, 10, None, 120)], collateral=[(29, 250000, None)])
    html = GetMissionObjectiveHTML(3012018, data)
    rows = []
    for icon, text in re.findall(r'<td width=36>(.*?)</td>\s*<td width=352>(.*?)</td>', html, re.S | re.I):
        path = re.search(r'src="([^"]+)"', icon).group(1)
        url = re.search(r'href=(showinfo:\d+)', icon)
        size = re.search(r'(?:size="|width=)(\d+)', icon).group(1)
        rows.append(dict(text=StripTags(text).strip(), path=path, size=int(size), url=url.group(1) if url else None))
    captions = [StripTags(text).strip() for text in re.findall(r'<div id=basetext>((?:(?!<div).)*?)<br>\s*<div><table>', html, re.S)]
    return dict(station=session.stationid, rows=rows, captions=captions,
                iskFile=Icon.ConvertIconNoToResPath('06_03')[0])


result = observe()
