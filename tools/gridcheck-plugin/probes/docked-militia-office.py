"""Read the docked NPC service grid and open the Militia Office when available."""
import blue
from eve.client.script.ui.shared.dockedUI.lobbyWnd import LobbyWnd
from eve.client.script.ui.shared.theatersOfWar.dashboard.dashboard import TheatersOfWarDashboardWnd

lobby = LobbyWnd.GetIfOpen()
for attempt in xrange(60):
    if lobby and lobby.serviceButtons.children:
        break
    blue.synchro.SleepWallclock(250)
    lobby = LobbyWnd.GetIfOpen()
if not session.stationid or not lobby or not lobby.serviceButtons.children:
    raise RuntimeError('No populated NPC station lobby')

station = sm.GetService('station').stationItem
eligible = sorted(sm.GetService('facwar').CheckStationElegibleForMilitia())
buttons = [button.name for button in lobby.serviceButtons.children]
office = next((button for button in lobby.serviceButtons.children if button.name == 'navyoffices'), None)
page = None
if office:
    office.OnClick()
    for attempt in xrange(60):
        window = TheatersOfWarDashboardWnd.GetIfOpen()
        if window and getattr(window.window_controller, 'selected_panel_id', None) is not None:
            page = window.window_controller.selected_panel_id
            break
        blue.synchro.SleepWallclock(250)
result = {'pilot': session.charid, 'station': session.stationid, 'system': session.solarsystemid2,
          'owner': station.ownerID, 'warfaction': session.warfactionid, 'eligible': eligible,
          'buttons': buttons, 'page': page}
