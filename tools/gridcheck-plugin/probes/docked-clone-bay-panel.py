"""Measure Clone Bay clicks for new, selected and minimized Character Sheets."""
import blue
from carbonui.uicore import uicore
from eve.client.script.ui.shared.dockedUI.lobbyWnd import LobbyWnd
from eve.client.script.ui.shared.neocom.characterSheetWindow import CharacterSheetWindow as Sheet, charsheet_expanded_setting
from eve.client.script.ui.shared.neocom.charsheet import PANEL_HOME_STATION, PANEL_JUMPCLONES

if session.stationid != 60003760:
    raise RuntimeError('Expected Jita 4-4')
for attempt in xrange(60):
    lobby = LobbyWnd.GetIfOpen()
    button = next((node for node in lobby.serviceButtons.children if node.name == 'medical'), None) if lobby else None
    if button:
        break
    blue.synchro.SleepWallclock(250)
if not button:
    raise RuntimeError('Expected the station Clone Bay button')

def panel(window):
    return window.GetActivePanelIDs()[1] if window else None

def wait_panel(wanted):
    for attempt in xrange(80):
        window = Sheet.GetIfOpen()
        if (wanted is None and not window) or (wanted is not None and window and panel(window) == wanted):
            return window
        blue.synchro.SleepWallclock(200)
    raise RuntimeError('Expected character sheet panel %s' % wanted)

def measure(original=None):
    window = Sheet.GetIfOpen()
    return dict(open=bool(window), same=window is not None and window is original,
                active=bool(window and uicore.registry.GetActive() is window),
                minimized=bool(window and window.IsMinimized()), panel=panel(window))

def click():
    uicore.registry.SetFocus(lobby)
    button.OnClick()

existing = Sheet.GetIfOpen()
if existing:
    existing.Close()
click()
window = wait_panel(PANEL_JUMPCLONES)
opened = measure(window)
click()
wait_panel(None)
closed = measure()
Sheet._OpenPanel(PANEL_HOME_STATION)
window = wait_panel(PANEL_HOME_STATION)
click()
wait_panel(PANEL_JUMPCLONES)
changed = measure(window)
window.Minimize(animate=False)
click()
wait_panel(None)
minimized_selected = measure()
Sheet._OpenPanel(PANEL_HOME_STATION)
window = wait_panel(PANEL_HOME_STATION)
window.Minimize(animate=False)
click()
wait_panel(PANEL_JUMPCLONES)
minimized_other = measure(window)
window.Close()
original_expansion = charsheet_expanded_setting.is_enabled()
try:
    charsheet_expanded_setting.set(False)
    click()
    window = wait_panel(PANEL_JUMPCLONES)
    compact_opened = measure(window)
    compact_opened['expanded'] = charsheet_expanded_setting.is_enabled()
    window.Close()
finally:
    charsheet_expanded_setting.set(original_expansion)
result = dict(pilot=session.charid, station=session.stationid, opened=opened, closed=closed, changed=changed,
              minimizedSelected=minimized_selected, minimizedOther=minimized_other, compactOpened=compact_opened)
