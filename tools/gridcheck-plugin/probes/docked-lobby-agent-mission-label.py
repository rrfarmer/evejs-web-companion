"""Observe local agent mission labels without changing the native pilot's journal."""
import re

import blue
from eve.client.script.ui.shared.dockedUI.lobbyWnd import LobbyWnd
from eve.client.script.ui.shared.userentry import AgentEntry


def entries(root):
    if isinstance(root, AgentEntry):
        yield root
        return
    for child in list(getattr(root, 'children', []) or []):
        for entry in entries(child):
            yield entry


def read_label(row, label):
    row_x, row_y, row_width, row_height = row.GetAbsolute()
    x, y, width, height = label.GetAbsolute()
    colored = re.search(r"<color=['\"]?([^>\s'\"/]+)['\"]?>\s*(.*?)\s*</color>", unicode(label.text), re.I)
    return dict(text=colored.group(2) if colored else unicode(label.text),
                color=colored.group(1).lower() if colored else None,
                top=y-row_y, right=row_x+row_width-x-width, width=width, height=height,
                fontSize=label.fontsize, rowHeight=row_height, display=bool(label.display))


def measure():
    window = LobbyWnd.GetIfOpen()
    if not window or not session.stationid:
        raise RuntimeError('Open Station Services while docked at an NPC station')
    old = settings.user.ui.Get('stationsLobbyTabs', None)
    window._tabs.SelectByID('agentsPanel')
    try:
        for attempt in xrange(24):
            rows = list(entries(window))
            if rows:
                break
            blue.synchro.SleepWallclock(250)
        found = []
        for row in rows:
            agent_id = row.sr.node.charID
            mission = sm.GetService('journal').GetActiveMissionForAgent(agent_id)
            label = getattr(row.sr, 'missionLabel', None)
            found.append(dict(id=agent_id, name=unicode(row.sr.namelabel.text),
                              state=mission.missionState if mission else None,
                              label=read_label(row, label) if label and label.text else None))
        return dict(pilot=session.charid, station=session.stationid, agents=found)
    finally:
        if old:
            window._tabs.SelectByID(old)


result = measure()
