"""The docked Ship hangar's item menus for a FITTED ship that is not flown and an unfitted one: the hangar listed through
invCache (List(flagHangar)), each assembled ship not flown read for fitted items (GetInventoryFromId(itemID).List() - an item
in a module, rig or subsystem slot flag; at most 30 ships, until one of each is found), then menusvc.InvItemMenu of each built
as the client builds a shown menu (CreateMenuDataFromRawTuples). No window is changed, no menu opened, no entry chosen."""
import blue
def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def entry_data(e, depth):
    row = {'cls': type(e).__name__, 'path': safe(lambda: e.GetLabelPath()), 'text': str(safe(lambda: unicode(e.GetText()).encode('utf-8')))[:60]}
    row['group'] = str(getattr(e, 'menuGroupID', None))
    row['enabled'] = safe(lambda: e.IsEnabled())
    if safe(lambda: e.HasSubMenuData()) is True:
        row['sub'] = '(sub)'
    elif safe(lambda: e.HasFunction()) is True:
        row['func'] = True
    return row

def entries(menu):
    return [entry_data(e, 0) if e is not None else None for e in menu.GetEntries()]

def measure():
    from carbonui.control.contextMenu.menuDataFactory import CreateMenuDataFromRawTuples
    from eveservices.menu import GetMenuService
    inv = sm.GetService('invCache')
    hangar = inv.GetInventory(const.containerHangar).List(const.flagHangar)
    ships = [r for r in hangar if r.categoryID == 6 and r.singleton and r.groupID != 29 and r.itemID != session.shipid]
    slot_flags = set(range(11, 35)) | set(range(92, 100)) | set(range(125, 133))
    out = {'ships': len(ships), 'scanned': []}
    fitted = None
    bare = None
    for rec in ships[:30]:
        listed = safe(lambda: inv.GetInventoryFromId(rec.itemID).List())
        n = len([x for x in listed if getattr(x, 'flagID', None) in slot_flags]) if isinstance(listed, list) else str(listed)[:80]
        out['scanned'].append([rec.itemID, rec.typeID, n])
        if isinstance(n, int) and n > 0 and fitted is None:
            fitted = rec
        if n == 0 and bare is None:
            bare = rec
        if fitted is not None and bare is not None:
            break
    for key, rec in (('fitted', fitted), ('bare', bare)):
        if rec is None:
            out[key] = None
            continue
        menu = safe(lambda: CreateMenuDataFromRawTuples(GetMenuService().InvItemMenu([(rec, 0, None)])))
        out[key] = {'itemID': rec.itemID, 'typeID': rec.typeID, 'menu': entries(menu) if hasattr(menu, 'GetEntries') else str(menu)[:200]}
    return dict(station=session.stationid, ship=session.shipid, out=out)

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
