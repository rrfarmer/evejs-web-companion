"""Read the menu the installed client builds for a hangar blueprint's Industry row (BlueprintEntry.GetMenu)."""
import blue
from carbonui.control.contextMenu.menuDataFactory import CreateMenuDataFromRawTuples
from eveservices.menu import GetMenuService
from inventorycommon import const
import localization

TYPE_ID = 2455  # Hobgoblin I Blueprint

def hangar_items():
    inv = sm.GetService('invCache').GetInventory(const.containerHangar)
    return [row for row in inv.List(const.flagHangar) if row.typeID == TYPE_ID and row.ownerID == session.charid]

given = None
if not hangar_items():
    given = str(sm.RemoteSvc('slash').SlashCmd('/giveitem %d 1' % TYPE_ID))
    for _ in xrange(40):
        if hangar_items():
            break
        blue.synchro.SleepWallclock(250)
items = hangar_items()
if not items:
    raise RuntimeError('No Hobgoblin I Blueprint in the hangar: %r' % given)
item = items[0]

def read(menu, depth=0):
    out = []
    for entry in (menu.GetEntries() if menu is not None else []):
        if entry is None:
            out.append('---')
            continue
        try:
            text = entry.GetText()
        except Exception as e:
            text = 'ERR %r' % e
        path = None
        try:
            path = entry.GetLabelPath()
        except Exception:
            pass
        row = {'text': text, 'path': path, 'cls': entry.__class__.__name__}
        try:
            if depth < 1 and hasattr(entry, 'HasSubMenuData') and entry.HasSubMenuData():
                row['sub'] = read(entry.GetSubMenuData(), depth + 1)
        except Exception as e:
            row['sub'] = 'ERR %r' % e
        out.append(row)
    return out

menu_svc = GetMenuService()
raw = menu_svc.GetMenuFromItemIDTypeID(item.itemID, item.typeID, includeMarketDetails=True, invItem=item)
raw = list(raw)
raw.append((localization.GetByLabel('UI/Industry/Facility'), menu_svc.CelestialMenu(itemID=session.stationid)))
row_menu = read(CreateMenuDataFromRawTuples(raw))
hangar_menu = read(CreateMenuDataFromRawTuples(menu_svc.InvItemMenu([(item, True, None)])))
result = {'pilot': session.charid, 'station': session.stationid, 'role': session.role, 'given': given,
          'item': item.itemID, 'flag': item.flagID, 'singleton': item.singleton, 'quantity': item.quantity,
          'rowMenu': row_menu, 'hangarMenu': hangar_menu}
