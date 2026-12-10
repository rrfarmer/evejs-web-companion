"""Measure the Academy Ship Service button and window toggle at Manifest V."""
import blue
from academyships.client.feature_flag import is_academy_ships_enabled
from academyships.client.ui.academy_ship_window import AcademyShipWindow
from carbonui.uicore import uicore
from eve.client.script.ui.shared.dockedUI.lobbyWnd import LobbyWnd
from eve.client.script.ui.station.insurance.base_insurance import InsuranceWindow


def wait_for(predicate, message):
    for attempt in xrange(100):
        value = predicate()
        if value:
            return value
        blue.synchro.SleepWallclock(200)
    raise RuntimeError(message)


def get_button():
    lobby = LobbyWnd.GetIfOpen()
    if lobby and lobby.academyShipButtonParent.display:
        return next((child for child in lobby.academyShipButtonParent.children
                     if child.name == 'academyShipButton'), None)


def press(button):
    button.on_clicked(button)
    blue.synchro.SleepWallclock(300)


def state(original=None):
    window = AcademyShipWindow.GetIfOpen()
    return dict(open=bool(window), same=window is not None and window is original,
                minimized=bool(window and window.IsMinimized()),
                active=bool(window and uicore.registry.GetActive() is window),
                obscured=bool(window and window.ObscuredByOtherWindows()),
                size=list(window.GetAbsolute()[2:]) if window else None)


if session.stationid != 60015249 or not is_academy_ships_enabled():
    raise RuntimeError('Expected the Academy service at Manifest V')

button = wait_for(get_button, 'No Academy Ship Service button')
if not button.enabled:
    raise RuntimeError('Expected an enabled Academy Ship Service button')
lobby = LobbyWnd.GetIfOpen()
bounds = list(button.GetAbsolute())
corvette = list(lobby.corvetteButtonParent.GetAbsolute())
services = list(lobby.serviceButtons.GetAbsolute())
AcademyShipWindow.CloseIfOpen()
InsuranceWindow.CloseIfOpen()
try:
    press(button)
    original = wait_for(AcademyShipWindow.GetIfOpen, 'Academy window did not open')
    opened = state(original)
    original.Minimize(animate=False)
    minimized = state(original)
    press(button)
    restored = state(original)
    insurance = InsuranceWindow.Open()
    insurance.left = original.left + 20
    insurance.top = original.top + 20
    insurance.UpdateAlignment()
    uicore.registry.SetFocus(insurance)
    blue.synchro.SleepWallclock(300)
    covered = state(original)
    press(button)
    raised = state(original)
    press(button)
    closed = state(original)
finally:
    InsuranceWindow.CloseIfOpen()
    AcademyShipWindow.CloseIfOpen()

result = dict(pilot=session.charid, station=session.stationid, system=session.solarsystemid2,
              region=session.regionid, button=dict(label=button.label, enabled=button.enabled, bounds=bounds,
                                                   corvetteGap=bounds[1]-corvette[1]-corvette[3],
                                                   servicesGap=services[1]-bounds[1]-bounds[3]),
              opened=opened, minimized=minimized, restored=restored, covered=covered, raised=raised, closed=closed)
