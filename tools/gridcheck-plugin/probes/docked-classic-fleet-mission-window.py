"""Observe the classic mission window when a fleet link changes owners."""
import blue
from eve.client.script.ui.station.agents import agents as agents_module, missionDetailsWindow


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    agents = sm.GetService('agents')
    original_read = agents.GetMissionInfo
    original_html = missionDetailsWindow.agentDialogueUtil.GetMissionDetailsWindowHTML
    original_available = agents_module.are_missions_in_job_board_available
    agent, peer, stranger = 3012018, 140000006, 140000002
    calls, rendered, cases = [], [], []
    first = None
    link = sm.GetService('link')
    if agents.missionDetailsWindows.get(agent) and not agents.missionDetailsWindows[agent].destroyed:
        raise RuntimeError('Expected no mission window for the selected agent')

    def read(agent_id, owner=None, content=None):
        calls.append([agent_id, owner, content])
        return dict(owner=owner) if owner in (session.charid, peer) else None

    def html(mission, agent_id):
        owner = mission['owner']
        rendered.append(owner)
        return '<html><body>Mission owned by %s</body></html>' % owner

    try:
        agents.GetMissionInfo = read
        missionDetailsWindow.agentDialogueUtil.GetMissionDetailsWindowHTML = html
        agents_module.are_missions_in_job_board_available = lambda: False
        for owner in (session.charid, peer, peer, stranger):
            call_count, render_count = len(calls), len(rendered)
            link.resolve('fleetmission:%s//%s' % (agent, owner), 'Mission Journal')
            for _ in xrange(60):
                wnd = agents.missionDetailsWindows.get(agent)
                if len(calls) > call_count and (len(rendered) > render_count or wnd.destroyed):
                    break
                blue.synchro.SleepWallclock(25)
            else:
                raise RuntimeError('Mission window did not settle')
            if first is None:
                first = wnd
            cases.append(dict(owner=owner, reused=wnd is first, closed=bool(wnd.destroyed),
                              rendered=rendered[-1] if len(rendered) > render_count else None,
                              caption=wnd.caption if not wnd.destroyed else None,
                              minimum=list(wnd.default_minSize)))
        return dict(station=session.stationid, pilot=session.charid, agent=agent, cases=cases, calls=calls)
    finally:
        agents.GetMissionInfo = original_read
        missionDetailsWindow.agentDialogueUtil.GetMissionDetailsWindowHTML = original_html
        agents_module.are_missions_in_job_board_available = original_available
        wnd = agents.missionDetailsWindows.get(agent)
        if wnd and not wnd.destroyed:
            wnd.Close()


result = observe()
