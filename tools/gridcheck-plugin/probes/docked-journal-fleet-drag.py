"""Capture the Journal mission row's native drag data and editor link."""
from eve.client.script.ui.control.eveEditPlainText import EditPlainText
from eve.client.script.ui.shared.neocom.journal import JournalWindow
from eve.client.script.ui.station.missions import missionentry
from utillib import KeyVal


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    journal = sm.GetService('journal')
    details = journal.GetMyAgentJournalDetails
    live = details()
    missions = [(2, False, 'UI/Agents/MissionTypes/Encounter', 'Active', 3012018, None, [], False, False, None),
                (1, False, 'UI/Agents/MissionTypes/Encounter', 'Offer', 3016815, None, [], False, False, None)]
    wnd = JournalWindow.Open()
    editor = EditPlainText(parent=uicore.layer.main, width=400, height=100)
    native_session = getattr(missionentry, 'session', None)
    cases = []
    try:
        journal.GetMyAgentJournalDetails = lambda: (missions, live[1])
        wnd.ShowAgentTab(0)
        for node in wnd.sr.scroll.GetNodes():
            panel = missionentry.VirtualAgentMissionEntry(parent=wnd)
            try:
                panel.Startup()
                panel.Load(node)
                for membership in (None, 7015008, None):
                    missionentry.session = KeyVal(charid=session.charid, fleetid=membership)
                    nodes = panel.GetDragData()
                    editor.SetValue('')
                    editor.OnDropDataDelegate(None, nodes)
                    cases.append(dict(agent=node.agentID, fleet=bool(membership), count=len(nodes),
                                      nodes=[dict(agent=entry.agentID, pilot=entry.charID, label=entry.label,
                                                  guid=entry.__guid__) for entry in nodes], markup=editor.GetValue()))
            finally:
                panel.Close()
        return dict(station=session.stationid, pilot=session.charid, liveRows=len(live[0]), cases=cases)
    finally:
        if native_session is None:
            if hasattr(missionentry, 'session'):
                del missionentry.session
        else:
            missionentry.session = native_session
        journal.GetMyAgentJournalDetails = details
        editor.Close()
        wnd.Close()


result = observe()
