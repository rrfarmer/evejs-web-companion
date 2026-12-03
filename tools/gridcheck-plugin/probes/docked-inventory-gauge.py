"""The docked Inventory window's (invWindow.InventoryPrimary) capacity gauge for the station's Item hangar, Ship hangar, the
active ship's cargo and the first hangar ship's cargo: for each the window's ShowInvContainer on its invID (branchHistory off),
read 2 s after - the gauge's capacityText text and display, its fill's width (proportion), the controller's hasCapacity and
GetCapacity (used, capacity and their Python types), the item count and the price label. The container shown before is shown
again at the end. Opened with uicore.cmd.OpenInventory if it was not open (closed again at the end)."""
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
        return unicode(v)[:80].encode('utf-8')
    except Exception:
        return str(v)[:80]

def measure():
    opened = InventoryPrimary.GetIfOpen()
    if opened is None:
        uicore.cmd.OpenInventory()
        blue.synchro.SleepWallclock(2500)
    wnd = InventoryPrimary.GetIfOpen()
    if wnd is None:
        return {'fixtureError': 'no inventory window'}
    before = getattr(wnd, 'currInvID', None)
    out = {}
    try:
        blue.synchro.SleepWallclock(1500)
        hangarShip = None
        for item in (safe(lambda: sm.GetService('invCache').GetInventory(const.containerHangar).List(const.flagHangar)) or []):
            if getattr(item, 'categoryID', None) == const.categoryShip and item.singleton and item.itemID != session.shipid:
                hangarShip = item.itemID
                break
        targets = [('items', ('StationItems', session.stationid)), ('ships', ('StationShips', session.stationid)), ('cargo', ('ShipCargo', session.shipid))]
        if hangarShip:
            targets.append(('hangarShip', ('ShipCargo', hangarShip)))
        for key, invID in targets:
            safe(lambda: wnd.ShowInvContainer(invID, branchHistory=False))
            blue.synchro.SleepWallclock(2000)
            g = wnd.capacityGauge
            ctrl = safe(lambda: wnd.invCont.invController)
            cap = safe(lambda: ctrl.GetCapacity()) if getattr(ctrl, 'hasCapacity', False) else None
            out[key] = dict(invID=text(invID), text=text(safe(lambda: g.capacityText.text)), display=safe(lambda: g.display),
                            fill=safe(lambda: round(g.capacityGauge.width, 4)), hasCapacity=safe(lambda: ctrl.hasCapacity),
                            used=text(safe(lambda: repr(cap.used))) if cap is not None else None,
                            capacity=text(safe(lambda: repr(cap.capacity))) if cap is not None else None,
                            numItems=text(safe(lambda: wnd.numItemsLabel.text)), price=text(safe(lambda: wnd.totalPriceLabel.text)))
    finally:
        if before is not None:
            safe(lambda: wnd.ShowInvContainer(before, branchHistory=False))
            blue.synchro.SleepWallclock(500)
        if opened is None:
            safe(lambda: wnd.Close())
    return dict(station=session.stationid, before=text(before), gauges=out)

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
