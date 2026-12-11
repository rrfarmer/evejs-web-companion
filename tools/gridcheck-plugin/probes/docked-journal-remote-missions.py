"""Measure the Agent Missions remote-action icons and empty slots."""
from eve.client.script.ui.control.eveIcon import Icon
from eve.client.script.ui.shared.neocom.journal import JournalWindow
from eve.client.script.ui.station.missions.missionentry import VirtualAgentMissionEntry


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    journal = sm.GetService('journal')
    details = journal.GetMyAgentJournalDetails
    live = details()
    source = [(False, False, 3012018, 'Neither'), (True, False, 3016815, 'Accept'),
              (False, True, 3013471, 'Complete'), (True, True, 3018884, 'Both')]
    wnd = JournalWindow.Open()
    try:
        def projected(cases):
            return [(1, False, 'UI/Agents/MissionTypes/Encounter', name, agent, None, [], offer, complete, None)
                    for offer, complete, agent, name in cases]

        def snapshot(cases):
            journal.GetMyAgentJournalDetails = lambda: (projected(cases), live[1])
            wnd.ShowAgentTab(0)
            rows = []
            for node in wnd.sr.scroll.GetNodes():
                panel = VirtualAgentMissionEntry(parent=wnd)
                try:
                    panel.Startup()
                    panel.Load(node)
                    rows.append(dict(agent=node.agentID, labelLeft=panel.sr.label.left,
                                     icons=[dict(path=Icon.ConvertIconNoToResPath(data[0])[0], hint=icon.hint or '',
                                                 size=[icon.width, icon.height], offset=[icon.left, icon.top])
                                            for data, icon in zip(node.missionIconData, panel.sr.iconList)]))
                finally:
                    panel.Close()
            return rows

        return dict(station=session.stationid, liveRows=len(live[0]), mixed=snapshot(source),
                    ordinary=snapshot(source[:1]), paths=[Icon.ConvertIconNoToResPath(i)[0]
                                                          for i in ('ui_38_16_38', 'ui_38_16_39')])
    finally:
        journal.GetMyAgentJournalDetails = details
        wnd.Close()


result = observe()
