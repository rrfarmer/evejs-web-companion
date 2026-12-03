"""The docked Inventory window (invWindow.InventoryPrimary): the first ship under Ship hangar expanded (its TreeViewEntry
ShowChildren) and selected (the window's ShowInvContainer on its invID), read 2 s after: the tree rows from that ship to the
next root (class, place relative to the window, label, level, icon, data id), the window's caption and currInvID, the right
pane's capacity gauge text, item count and price labels, and the shown items' names (the first 12). Then the container shown
before is shown again (branchHistory off) and the ship's children hidden. Opened with uicore.cmd.OpenInventory if it was not
open (closed again at the end)."""
import blue
from carbonui.uicore import uicore
from eve.client.script.ui.shared.inventory.invWindow import InventoryPrimary

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def text(v):
    try:
        return unicode(v)[:60].encode('utf-8')
    except Exception:
        return str(v)[:60]

def measure():
    opened = InventoryPrimary.GetIfOpen()
    if opened is None:
        uicore.cmd.OpenInventory()
        blue.synchro.SleepWallclock(2500)
    wnd = InventoryPrimary.GetIfOpen()
    if wnd is None:
        return {'fixtureError': 'no inventory window'}
    before = getattr(wnd, 'currInvID', None)
    target = None
    try:
        blue.synchro.SleepWallclock(1500)
        wl, wt, ww, wh = wnd.GetAbsolute()
        def rect(o):
            r = safe(lambda: o.GetAbsolute())
            return [r[0] - wl, r[1] - wt, r[2], r[3]] if isinstance(r, tuple) else r
        def entries():
            out = []
            def twalk(o, d=0):
                if d > 30 or len(out) >= 90:
                    return
                if not getattr(o, 'display', True):
                    return
                if 'TreeViewEntry' in type(o).__name__:
                    out.append(o)
                for c in (getattr(o, 'children', None) or []):
                    twalk(c, d + 1)
            twalk(wnd.tree)
            return out
        active = session.shipid
        for e in entries():
            did = safe(lambda: e.data.GetID())
            if isinstance(did, tuple) and did and did[0] == 'ShipCargo' and did[1] != active and safe(lambda: e.level) == 1:
                target = e
                break
        if target is None:
            return {'fixtureError': 'no hangar ship entry'}
        tid = target.data.GetID()
        safe(lambda: target.ShowChildren())
        blue.synchro.SleepWallclock(1000)
        safe(lambda: wnd.ShowInvContainer(tid, branchHistory=False))
        blue.synchro.SleepWallclock(2000)
        rows = []
        started = False
        for e in entries():
            did = safe(lambda: e.data.GetID())
            if did == tid:
                started = True
            elif started and safe(lambda: e.level) is not None and safe(lambda: e.level) <= 1 and 'ShipCargo' in str(did) and len(rows) > 1:
                rows.append(['next', rect(e), text(getattr(getattr(e, 'label', None), 'text', ''))])
                break
            if started:
                lab = getattr(e, 'label', None)
                icon = getattr(e, 'icon', None)
                rows.append([type(e).__name__, rect(e), text(getattr(lab, 'text', '')) if lab is not None else None, safe(lambda: e.level),
                             text(safe(lambda: icon.texturePath))[-44:] if icon is not None else None, text(did)])
                if len(rows) > 12:
                    break
        inv = getattr(wnd, 'invCont', None)
        names = []
        for n in (safe(lambda: inv.scroll.GetNodes()) or [])[:12] if inv is not None else []:
            it = getattr(n, 'item', None)
            names.append([text(safe(lambda: n.label)) if getattr(n, 'label', None) else None, safe(lambda: it.typeID), safe(lambda: it.stacksize)])
        gauge = safe(lambda: wnd.capacityGauge.capacityText.text)
        return dict(station=session.stationid, rect=[wl, wt, ww, wh], before=text(before), shown=text(getattr(wnd, 'currInvID', None)),
                    caption=text(safe(lambda: wnd.GetCaption())), invCont=type(inv).__name__ if inv is not None else None,
                    gauge=text(gauge), numItems=text(safe(lambda: wnd.numItemsLabel.text)), price=text(safe(lambda: wnd.totalPriceLabel.text)),
                    rows=rows, nodes=names)
    finally:
        if before is not None and target is not None:
            safe(lambda: wnd.ShowInvContainer(before, branchHistory=False))
            blue.synchro.SleepWallclock(500)
        if target is not None:
            safe(lambda: target.HideChildren())
        if opened is None:
            safe(lambda: wnd.Close())

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
