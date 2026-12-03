"""The docked Inventory window's (invWindow.InventoryPrimary) more-options menu: GetMenuMoreOptions() built (no menu opened,
nothing chosen) - each entry's class, text, checked state and whether it is a separator or caption - and the window's caption,
compact and the header's extra content children. Opened with uicore.cmd.OpenInventory if it was not open (closed again)."""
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
    try:
        blue.synchro.SleepWallclock(1000)
        menu = safe(lambda: wnd.GetMenuMoreOptions())
        rows = []
        entries = safe(lambda: menu.GetEntries()) if hasattr(menu, 'GetEntries') else safe(lambda: list(menu))
        for e in (entries if isinstance(entries, list) else []):
            if e is None:
                rows.append(None)
                continue
            rows.append([type(e).__name__, text(safe(lambda: e.GetText())), safe(lambda: e.GetLabelPath()), safe(lambda: e.IsChecked()) if hasattr(e, 'IsChecked') else None])
        return dict(station=session.stationid, caption=text(safe(lambda: wnd.GetCaption())), compact=safe(lambda: wnd.compact),
                    menuClass=type(menu).__name__, entries=rows if rows else text(entries))
    finally:
        if opened is None:
            safe(lambda: wnd.Close())

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
