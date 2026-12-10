"""Measure Security Office eligibility, toggle behavior and a read-only tag quote."""
import blue
import localization
from carbonui.uicore import uicore
from eve.client.script.ui.shared.dockedUI.lobbyWnd import LobbyWnd
from eve.client.script.ui.station.securityOfficeWindow import SecurityOfficeWindow as Office
from evestations.data import service_in_station_operation

station_checks = [(60012292, 33), (60012607, 33), (60003760, 14)]
service = sm.GetService('securityOfficeSvc')
checks = []
for station_id, operation_id in station_checks:
    checks.append(dict(station=station_id, eligible=service.CanAccessServiceInStation(station_id),
                       operation=service_in_station_operation(operation_id, 27)))
if session.stationid not in [row[0] for row in station_checks]:
    raise RuntimeError('Unexpected station for Security Office probe')
button = None
for attempt in xrange(80):
    lobby = LobbyWnd.GetIfOpen()
    if lobby and lobby.serviceButtons.children:
        button = next((node for node in lobby.serviceButtons.children if node.name == 'securityoffice'), None)
        break
    blue.synchro.SleepWallclock(250)
if not lobby or not lobby.serviceButtons.children:
    raise RuntimeError('No native docked service buttons')

def measure(original):
    window = Office.GetIfOpen()
    return dict(open=bool(window), same=window is not None and window is original,
                minimized=bool(window and window.IsMinimized()), active=bool(window and uicore.registry.GetActive() is window))

quote = initial = restored = closed = None
rect = None
if button:
    old = Office.GetIfOpen()
    if old:
        old.CloseByUser()
    button.OnClick()
    for attempt in xrange(80):
        window = Office.GetIfOpen()
        if window and getattr(window, 'submitButton', None) and window.currentSecurityStatus == -8.25:
            break
        blue.synchro.SleepWallclock(250)
    if not window or window.currentSecurityStatus != -8.25:
        raise RuntimeError('Expected staged security status -8.25')
    rect = list(window.GetAbsolute())
    initial = dict(current=window.currentSecurityStatus, target=window.targetSecurityStatus, fee=window.iskCostText.text)
    window.securityTagBar.UpdateCurrentSecAndTags(-7.75)
    blue.synchro.SleepWallclock(350)
    quote = dict(current=window.currentSecurityStatus, target=window.targetSecurityStatus,
                 fee=window.iskCostText.text, pve=window.pveText.text, pvp=window.pvpText.text)
    window.Minimize(animate=False)
    button.OnClick()
    blue.synchro.SleepWallclock(650)
    restored = measure(window)
    button.OnClick()
    blue.synchro.SleepWallclock(350)
    closed = measure(window)
result = dict(pilot=session.charid, station=session.stationid, visible=bool(button), checks=checks, rect=rect,
              initial=initial, quote=quote, restored=restored, closed=closed,
              title=localization.GetByLabel('UI/SecurityOffice/StationServiceName'),
              heading=localization.GetByLabel('UI/SecurityOffice/HeaderCaption'),
              description=localization.GetByLabel('UI/SecurityOffice/WindowSubheaderDescription'),
              exchange=localization.GetByLabel('UI/SecurityOffice/ExchangeTags'))
