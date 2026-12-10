"""Measure Jita Loyalty Point Store service button open, restore and close."""
import blue
import traceback
import uthread
from carbonui.uicore import uicore
from eve.client.script.ui.shared.dockedUI.lobbyWnd import LobbyWnd
from eve.client.script.ui.station.loyaltyPointStore.lpStoreWindow import LPStoreWindow as Store
from eve.client.script.ui.station.insurance.base_insurance import InsuranceWindow

if session.stationid != 60003760:
    raise RuntimeError('Expected Jita IV - Moon 4')

def wait_for(predicate, failure, attempts=100):
    for attempt in xrange(attempts):
        value = predicate()
        if value:
            return value
        blue.synchro.SleepWallclock(200)
    raise RuntimeError(failure)

def lobby_ready():
    lobby = LobbyWnd.GetIfOpen()
    return lobby if lobby and any(button.name == 'lpstore' for button in lobby.serviceButtons.children) else None

lobby = wait_for(lobby_ready, 'No native LP Store service button')
def activate(service_name="lpstore"):
    result = dict(finished=False, error=None)
    def click():
        try:
            lobby.OnSvcBtnClick(service_name)
        except Exception:
            result['error'] = traceback.format_exc()
        finally:
            result['finished'] = True
    uicore.registry.SetFocus(lobby)
    uthread.new(click)
    wait_for(lambda: result['finished'], 'Native LP Store command did not return')
    return result

def record(original=None):
    window = Store.GetIfOpen()
    return dict(open=bool(window), same=window is not None and window is original,
                active=bool(window and uicore.registry.GetActive() is window),
                minimized=bool(window and window.IsMinimized()),
                obscured=bool(window and window.ObscuredByOtherWindows()),
                issuers=list(window.corpIDs) if window else [], size=list(window.GetAbsolute()[2:]) if window else None)

existing = Store.GetIfOpen()
if existing:
    existing.CloseByUser()
first = activate()
window = Store.GetIfOpen()
opened = record(window)
minimized = restored = covered = raised = closed = None
if window:
    window.Minimize(animate=False)
    minimized = record(window)
    restore_command = activate()
    restored = record(window)
    old_insurance = InsuranceWindow.GetIfOpen()
    if old_insurance:
        old_insurance.CloseByUser()
    activate('insurance')
    insurance = wait_for(InsuranceWindow.GetIfOpen, 'Native Insurance window did not open')
    insurance.left = window.left + 20
    insurance.top = window.top + 20
    insurance.UpdateAlignment()
    uicore.registry.SetFocus(insurance)
    blue.synchro.SleepWallclock(300)
    covered = record(window)
    raise_command = activate()
    raised = record(window)
    close_command = activate()
    insurance.CloseByUser()
    closed = record(window)
    if Store.GetIfOpen():
        Store.GetIfOpen().CloseByUser()
else:
    restore_command = raise_command = close_command = None
result = dict(pilot=session.charid, station=session.stationid, first=first, opened=opened, minimized=minimized, restored=restored,
              covered=covered, raised=raised, closed=closed, restoreCommand=restore_command,
              raiseCommand=raise_command, closeCommand=close_command)
