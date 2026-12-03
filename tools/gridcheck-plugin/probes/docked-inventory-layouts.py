"""The docked Inventory window (invWindow.InventoryPrimary) in three layouts, each read 2 s after it is set: as found; with the
sidebar hidden (wnd._is_tree_expanded_setting.set(False)); in compact mode with the sidebar shown (wnd.compact = True) - for each
the places of its named parts (sr.main, dividerCont, rightCont, topRightCont2, the top action container, the quick filter and its
parent, capacityGauge, invCont, bottomRightCont, the item count label) relative to the window, and the paddings of the top
action container, bottomRightCont, rightCont and invCont. The sidebar setting and compact are set back as found after. Opened
with uicore.cmd.OpenInventory if it was not open (closed again at the end)."""
import blue
from carbonui.uicore import uicore
from eve.client.script.ui.shared.inventory.invWindow import InventoryPrimary

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def measure():
    opened = InventoryPrimary.GetIfOpen()
    if opened is None:
        uicore.cmd.OpenInventory()
        blue.synchro.SleepWallclock(2500)
    wnd = InventoryPrimary.GetIfOpen()
    if wnd is None:
        return {'fixtureError': 'no inventory window'}
    tree0 = safe(lambda: wnd._is_tree_expanded_setting.get())
    compact0 = safe(lambda: wnd.compact)
    out = {'found': {'tree': tree0, 'compact': compact0}}
    def read():
        wl, wt, ww, wh = wnd.GetAbsolute()
        def rect(o):
            r = safe(lambda: o.GetAbsolute())
            return [r[0] - wl, r[1] - wt, r[2], r[3]] if isinstance(r, tuple) else r
        parts = {'window': [ww, wh]}
        for key in ('sr.main', 'dividerCont', 'rightCont', 'topRightCont2', '_top_action_container', 'quickFilter', 'capacityGauge', 'invCont', 'bottomRightCont', 'numItemsLabel'):
            o = wnd.sr.main if key == 'sr.main' else getattr(wnd, key, None)
            if o is not None:
                parts[key] = [rect(o), safe(lambda: o.display), str(safe(lambda: o.padding))]
        qf = getattr(wnd, 'quickFilter', None)
        parts['quickFilterParent'] = str(safe(lambda: qf.parent.name)) + ' ' + str(safe(lambda: type(qf.parent).__name__))
        parts['inHeader'] = safe(lambda: qf.parent is wnd._search_field_header_parent)
        return parts
    try:
        blue.synchro.SleepWallclock(1500)
        out['asFound'] = read()
        safe(lambda: wnd._is_tree_expanded_setting.set(False))
        blue.synchro.SleepWallclock(2000)
        out['sidebarHidden'] = read()
        safe(lambda: wnd._is_tree_expanded_setting.set(True))
        blue.synchro.SleepWallclock(1500)
        wnd.compact = True
        blue.synchro.SleepWallclock(2000)
        out['compact'] = read()
    finally:
        safe(lambda: setattr(wnd, 'compact', compact0))
        blue.synchro.SleepWallclock(800)
        if isinstance(tree0, bool):
            safe(lambda: wnd._is_tree_expanded_setting.set(tree0))
        blue.synchro.SleepWallclock(800)
        out['restored'] = {'tree': safe(lambda: wnd._is_tree_expanded_setting.get()), 'compact': safe(lambda: wnd.compact)}
        if opened is None:
            safe(lambda: wnd.Close())
    return dict(station=session.stationid, layouts=out)

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
