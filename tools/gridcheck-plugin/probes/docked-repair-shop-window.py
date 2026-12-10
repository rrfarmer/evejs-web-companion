"""Measure the docked Repair Shop button as its current window state changes."""
import blue
from carbonui.uicore import uicore
from eve.client.script.ui.shared.dockedUI.lobbyWnd import LobbyWnd
from eve.client.script.ui.station.repairshop.base_repairshop import RepairShopWindow
from eve.client.script.ui.station.insurance.base_insurance import InsuranceWindow

if session.stationid != 60003760:
    raise RuntimeError('Expected Jita 4-4')
for attempt in xrange(60):
    lobby = LobbyWnd.GetIfOpen()
    if lobby and lobby.serviceButtons.children:
        break
    blue.synchro.SleepWallclock(250)
if not lobby or not lobby.serviceButtons.children:
    raise RuntimeError('Docked lobby did not populate')
services = {button.name: button for button in lobby.serviceButtons.children}

def press(service):
    services[service].OnClick()
    blue.synchro.SleepWallclock(700)

def measure(window_class, original):
    window = window_class.GetIfOpen()
    return dict(rect=list(window.GetAbsolute()) if window else None, open=bool(window), same=window is not None and window is original,
                minimized=bool(window and window.IsMinimized()),
                obscured=bool(window and window.ObscuredByOtherWindows()),
                active=bool(window and uicore.registry.GetActive() is window))

for window_class in (RepairShopWindow, InsuranceWindow):
    existing = window_class.GetIfOpen()
    if existing:
        existing.CloseByUser()
press('repairshop')
market = RepairShopWindow.GetIfOpen()
if not market:
    raise RuntimeError('Repair Shop did not open')
market.Minimize(animate=False)
minimized = measure(RepairShopWindow, market)
press('repairshop')
restored = measure(RepairShopWindow, market)
press('insurance')
insurance = InsuranceWindow.GetIfOpen()
if not insurance:
    raise RuntimeError('Insurance did not open')
insurance.left = market.left + 20
insurance.top = market.top + 20
insurance.UpdateAlignment()
uicore.registry.SetFocus(insurance)
blue.synchro.SleepWallclock(300)
covered = measure(RepairShopWindow, market)
press('repairshop')
raised = measure(RepairShopWindow, market)
press('repairshop')
closed = measure(RepairShopWindow, market)
if InsuranceWindow.GetIfOpen():
    InsuranceWindow.GetIfOpen().CloseByUser()
result = dict(pilot=session.charid, station=session.stationid, minimized=minimized, restored=restored,
              covered=covered, raised=raised, closed=closed)
