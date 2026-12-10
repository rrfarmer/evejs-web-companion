"""Read the native Fulcrum Loyalty Point Store issuers and both catalogues."""
import blue
import traceback
import uthread
from eve.client.script.ui.shared.dockedUI.lobbyWnd import LobbyWnd
from eve.client.script.ui.station.loyaltyPointStore.lpStoreWindow import LPStoreWindow as Store
from loyaltypoints.lpUtil import get_normal_lp_stores_in_station

if session.stationid != 60015187 or session.solarsystemid2 != 30100000:
    raise RuntimeError('Expected The Fulcrum in Zarzakh')

def until(predicate, message):
    for attempt in xrange(100):
        value = predicate()
        if value:
            return value
        blue.synchro.SleepWallclock(200)
    raise RuntimeError(message)

def lobby_ready():
    lobby = LobbyWnd.GetIfOpen()
    return lobby if lobby and any(button.name == 'lpstore' for button in lobby.serviceButtons.children) else None

lobby = until(lobby_ready, 'Expected native LP Store service')
owner = sm.GetService('station').stationItem.ownerID
expected = get_normal_lp_stores_in_station(session.stationid, owner)
command = dict(finished=False, error=None)
def click():
    try:
        lobby.OnSvcBtnClick('lpstore')
    except Exception:
        command['error'] = traceback.format_exc()
    finally:
        command['finished'] = True
uthread.new(click)
until(lambda: command['finished'], 'Native LP Store command did not return')
if command['error']:
    raise RuntimeError(command['error'])
window = until(Store.GetIfOpen, 'Native LP Store did not open')
svc = sm.GetService('lpstore')
catalogues = []
for index, issuer in enumerate(window.corpIDs):
    window.tabGroups.SelectByIdx(index)
    current = until(lambda: window.tabGroups.GetSelectedPanel(), 'Native loyalty panel did not select')
    offers = svc.GetOffers(issuer)
    catalogues.append(dict(issuer=issuer, selected=current.corpID, name=svc.GetCorpName(issuer), count=len(offers)))
window.CloseByUser()
result = dict(station=session.stationid, system=session.solarsystemid2, pilot=session.charid, owner=owner,
              nativeIssuers=list(expected), catalogues=catalogues)
