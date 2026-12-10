"""Measure the docked Market button as its current window state changes."""
import blue
from carbonui.uicore import uicore
from eve.client.script.ui.shared.dockedUI.lobbyWnd import LobbyWnd
from eve.client.script.ui.shared.market.marketbase import RegionalMarket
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
    return dict(open=bool(window), same=window is not None and window is original,
                minimized=bool(window and window.IsMinimized()),
                obscured=bool(window and window.ObscuredByOtherWindows()),
                active=bool(window and uicore.registry.GetActive() is window))

for window_class in (RegionalMarket, InsuranceWindow):
    existing = window_class.GetIfOpen()
    if existing:
        existing.CloseByUser()
press('market')
market = RegionalMarket.GetIfOpen()
if not market:
    raise RuntimeError('Market did not open')
market.Minimize(animate=False)
minimized = measure(RegionalMarket, market)
press('market')
restored = measure(RegionalMarket, market)
press('insurance')
insurance = InsuranceWindow.GetIfOpen()
if not insurance:
    raise RuntimeError('Insurance did not open')
insurance.left = market.left + 20
insurance.top = market.top + 20
insurance.UpdateAlignment()
uicore.registry.SetFocus(insurance)
blue.synchro.SleepWallclock(300)
covered = measure(RegionalMarket, market)
press('market')
raised = measure(RegionalMarket, market)
press('market')
closed = measure(RegionalMarket, market)
insurance.Minimize(animate=False)
press('insurance')
insurance_restored = measure(InsuranceWindow, insurance)
if InsuranceWindow.GetIfOpen():
    InsuranceWindow.GetIfOpen().CloseByUser()
result = dict(pilot=session.charid, station=session.stationid, minimized=minimized, restored=restored,
              covered=covered, raised=raised, closed=closed, insuranceRestored=insurance_restored)
