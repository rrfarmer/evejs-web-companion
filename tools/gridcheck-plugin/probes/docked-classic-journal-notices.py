"""Observe classic mission details refreshes while the window is minimized."""
from eve.client.script.ui.station.agents import missionDetailsWindow


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    agents = sm.GetService('agents')
    original_read = agents.GetMissionInfo
    original_html = missionDetailsWindow.agentDialogueUtil.GetMissionDetailsWindowHTML
    agent = 3012018
    calls, rendered, cases = [], [], []
    wnd = None
    source = {'value': 'Offered mission'}

    def read(agent_id, owner=None, content=None):
        calls.append(agent_id)
        return dict(briefing=source['value']) if source['value'] else None

    def html(mission, agent_id):
        rendered.append(mission['briefing'])
        return '<html><body>%s</body></html>' % mission['briefing']

    def record(step, action):
        before = len(calls)
        before_render = len(rendered)
        action()
        cases.append(dict(step=step, reads=len(calls)-before, closed=bool(wnd.destroyed),
                          minimized=bool(wnd.IsMinimized()) if not wnd.destroyed else None,
                          rendered=rendered[-1] if len(rendered) > before_render else None))

    try:
        agents.GetMissionInfo = read
        missionDetailsWindow.agentDialogueUtil.GetMissionDetailsWindowHTML = html
        wnd = missionDetailsWindow.MissionDetailsWindow.Open(windowID='codex-classic-journal-notices')
        wnd.ReconstructLayout(agent)
        wnd.Minimize(animate=False)
        record('unrelated', lambda: wnd.OnAgentMissionChange('accepted', agent+1))
        record('station', lambda: wnd.OnSessionChanged(False, session, {'stationid': (session.stationid, session.stationid)}))
        source['value'] = 'Accepted briefing'
        record('accepted', lambda: wnd.OnAgentMissionChange('accepted', agent))
        wnd.Minimize(animate=False)
        source['value'] = 'Revised briefing'
        record('modified', lambda: wnd.OnAgentMissionChange('modified', agent))
        wnd.Minimize(animate=False)
        record('completed', lambda: wnd.OnAgentMissionChange('completed', agent))
        wnd = missionDetailsWindow.MissionDetailsWindow.Open(windowID='codex-classic-journal-notices')
        wnd.ReconstructLayout(agent)
        wnd.Minimize(animate=False)
        source['value'] = None
        record('offer-expired', lambda: wnd.OnAgentMissionChange('offer_expired', agent))
        return dict(station=session.stationid, agent=agent, cases=cases)
    finally:
        agents.GetMissionInfo = original_read
        missionDetailsWindow.agentDialogueUtil.GetMissionDetailsWindowHTML = original_html
        if wnd and not wnd.destroyed:
            wnd.Close()


result = observe()
