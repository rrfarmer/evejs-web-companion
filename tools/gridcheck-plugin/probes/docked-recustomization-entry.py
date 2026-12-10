"""Measure which native character windows close on the docked recustomization command."""
import blue
import traceback
import uthread
from eve.client.script.ui.shared.dockedUI.lobbyWnd import LobbyWnd
from eve.client.script.ui.shared.neocom.characterSheetWindow import CharacterSheetWindow as Sheet
from eve.client.script.ui.shared.neocom.charsheet import PANEL_HOME_STATION
from eve.client.script.ui.shared.preview import PreviewCharacterWnd as Preview

def wait_for(predicate, description, attempts=120):
    for attempt in xrange(attempts):
        value = predicate()
        if value:
            return value
        blue.synchro.SleepWallclock(250)
    raise RuntimeError(description)

if session.stationid not in (60003754, 60003760):
    raise RuntimeError('Expected a Perimeter or Jita docked baseline')

def service_button():
    lobby = LobbyWnd.GetIfOpen()
    return next((node for node in lobby.serviceButtons.children if node.name == 'charcustomization'), None) if lobby else None

wait_for(service_button, 'Character Recustomization button did not appear')
views = sm.GetService('viewState')
doll_state = sm.GetService('station').GetPaperdollStateCache()
if doll_state != 0:
    raise RuntimeError('Expected normal recustomization without a paid-mode prompt, got %s' % doll_state)

def snapshot():
    return dict(view=views.GetActiveViewName(), sheet=bool(Sheet.GetIfOpen()), preview=bool(Preview.GetIfOpen()))

def use_service():
    before = snapshot()
    diagnostics = dict(finished=False, error=None)
    def click():
        try:
            LobbyWnd.GetIfOpen().OnSvcBtnClick(service_button().name)
        except Exception:
            diagnostics['error'] = traceback.format_exc()
        finally:
            diagnostics['finished'] = True
    uthread.new(click)
    wait_for(lambda: diagnostics['finished'], 'Recustomization command did not return', attempts=80)
    blue.synchro.SleepWallclock(1200)
    return dict(before=before, after=snapshot(), command=diagnostics)

Sheet._OpenPanel(PANEL_HOME_STATION)
wait_for(Sheet.GetIfOpen, 'Character Sheet did not open')
sheet = use_service()
preview = None
if views.GetActiveViewName() == 'hangar' and service_button():
    sm.GetService('preview').PreviewCharacter(session.charid)
    wait_for(Preview.GetIfOpen, 'Full Body preview did not open')
    preview = use_service()
result = dict(pilot=session.charid, station=session.stationid, dollState=doll_state, sheet=sheet, preview=preview)
