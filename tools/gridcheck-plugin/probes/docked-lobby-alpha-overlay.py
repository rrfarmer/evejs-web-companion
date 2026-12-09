"""Observe Omega frames and hover states on native Station Services ship entries."""
import blue
from eve.client.script.ui.shared.dockedUI.inventory import InventoryPanel
from eve.client.script.ui.shared.dockedUI.lobbyWnd import LobbyWnd
from inventorycommon.const import VIEWMODE_CARDS, VIEWMODE_DETAILS, VIEWMODE_ICONS, VIEWMODE_LIST
from omega.client.clone_grade_svc import get_clone_grade_svc


def descendants(root):
    yield root
    for child in list(getattr(root, 'children', []) or []):
        for descendant in descendants(child):
            yield descendant


def item_view(row):
    overlay = getattr(row, 'omegaIcon', None)
    state = dict(id=row.rec.itemID, type=row.rec.typeID, entry=type(row).__name__)
    if overlay and overlay.display:
        image = next(child for child in overlay.iconCont.children if child.name == 'icon')
        state['overlay'] = dict(
            size=list(overlay.GetAbsolute()[2:]), opacity=round(overlay.opacity, 3),
            frameOpacity=round(overlay.frame.opacity, 3), hoverOpacity=round(overlay.iconCont.opacity, 3),
            iconSize=[image.width, image.height])
    hover = getattr(row, 'hoverIcon', None)
    if hover:
        state['actionOpacity'] = round(hover.opacity, 3)
    return state


def read():
    window = LobbyWnd.GetIfOpen()
    if not window or not session.stationid:
        raise RuntimeError('Open Station Services at an NPC station')
    tab = settings.user.ui.Get('stationsLobbyTabs', None)
    window._tabs.SelectByID('inventoryPanel')
    blue.synchro.SleepWallclock(1800)
    panel = next(node for node in descendants(window) if isinstance(node, InventoryPanel))
    inner = panel._tabs.GetSelectedIdx()
    modes = {}
    try:
        panel._tabs.SelectByIdx(0)
        blue.synchro.SleepWallclock(1300)
        inventory = next(node for node in descendants(panel) if type(node).__name__ == 'StationShips')
        original = inventory.viewMode
        try:
            for mode in (VIEWMODE_CARDS, VIEWMODE_ICONS, VIEWMODE_DETAILS, VIEWMODE_LIST):
                inventory.SetInvContViewMode(mode)
                blue.synchro.SleepWallclock(700)
                entries = [node for node in descendants(inventory)
                           if getattr(getattr(node, 'rec', None), 'typeID', None) in (587, 19722)
                           and hasattr(node, 'omegaIcon')]
                measured = []
                for row in entries:
                    values = dict(idle=item_view(row))
                    if row.rec.typeID == 19722:
                        try:
                            row.OnMouseEnter()
                            blue.synchro.SleepWallclock(300)
                            values['hover'] = item_view(row)
                        finally:
                            row.OnMouseExit()
                        blue.synchro.SleepWallclock(350)
                        values['exit'] = item_view(row)
                    measured.append(values)
                modes[mode] = measured
        finally:
            inventory.SetInvContViewMode(original)
    finally:
        panel._tabs.SelectByIdx(inner)
        if tab:
            window._tabs.SelectByID(tab)
    grade = get_clone_grade_svc()
    return dict(pilot=session.charid, station=session.stationid, omega=grade.is_omega_with_grace_period(),
                restricted=dict(rifter=grade.is_restricted_for_alpha(587), naglfar=grade.is_restricted_for_alpha(19722)),
                views=modes)


result = read()
