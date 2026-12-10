"""Read the actual Resource Wars gate and issuer order from the docked native LP Store."""
import blue
import dis
import traceback
import uthread
from eve.client.script.ui.shared.dockedUI.lobbyWnd import LobbyWnd
from eve.client.script.ui.station.loyaltyPointStore.lpStoreWindow import LPStoreWindow as Store

def until(predicate, message, attempts=100):
    for attempt in xrange(attempts):
        value = predicate()
        if value:
            return value
        blue.synchro.SleepWallclock(200)
    raise RuntimeError(message)

if session.stationid not in (60015218, 60003760, 60012607):
    raise RuntimeError('Expected Hotak, Jita or Arnon')
item = sm.GetService('map').GetItem(session.solarsystemid2)
rw = sm.GetService('rwService')
active = rw.is_rw_system()
method = rw.get_rw_corp_for_faction_and_system
code = method.im_func.func_code
commands = []
offset = 0
while offset < len(code.co_code):
    start = offset
    opcode = ord(code.co_code[offset])
    offset += 1
    argument = None
    if opcode >= dis.HAVE_ARGUMENT:
        argument = ord(code.co_code[offset]) + (ord(code.co_code[offset + 1]) << 8)
        offset += 2
    commands.append((start, dis.opname[opcode], argument))
if code.co_argcount == 3:
    issuer = method(item.factionID, session.solarsystemid2)
else:
    issuer = method(item.factionID)

def lobby_ready():
    lobby = LobbyWnd.GetIfOpen()
    return lobby if lobby and any(button.name == 'lpstore' for button in lobby.serviceButtons.children) else None

lobby = until(lobby_ready, 'Expected native LP Store service')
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
window = Store.GetIfOpen()
catalogues = []
if window:
    svc = sm.GetService('lpstore')
    for index, corp_id in enumerate(window.corpIDs):
        window.tabGroups.SelectByIdx(index)
        panel = until(lambda: window.tabGroups.GetSelectedPanel(), 'Native loyalty panel did not select')
        catalogues.append(dict(issuer=corp_id, selected=panel.corpID,
                               name=svc.GetCorpName(corp_id), count=len(svc.GetOffers(corp_id))))
    window.CloseByUser()
result = dict(station=session.stationid, pilot=session.charid, system=session.solarsystemid2,
              faction=item.factionID, security=item.security, active=active, candidate=issuer, catalogues=catalogues,
              command=command, gate=dict(args=list(code.co_varnames[:code.co_argcount]), names=list(code.co_names), ops=commands))
