"""A FITTED ship's menu in the docked Ship hangar when it is not flown. Staged in the native reference copy: the flown ship given
a module by the GM slash (/fit me 2873, fitted offline, as 14044), then another assembled hangar ship of the same type boarded
(station.TryActivateShip), the first ship's menusvc.InvItemMenu read as the client builds a shown menu
(CreateMenuDataFromRawTuples), with an unfitted hangar ship's for contrast; then the first ship boarded again. The module stays
fitted on the first ship (written in the result). No menu is opened, no entry chosen, nothing undocks."""
import blue

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def wait_for(test, tries=40, step=500):
    for _ in xrange(tries):
        if safe(test) is True:
            return True
        blue.synchro.SleepWallclock(step)
    return False

def entry_data(e):
    return {'path': safe(lambda: e.GetLabelPath()), 'text': str(safe(lambda: unicode(e.GetText()).encode('utf-8')))[:60],
            'group': str(getattr(e, 'menuGroupID', None))}

def measure():
    from carbonui.control.contextMenu.menuDataFactory import CreateMenuDataFromRawTuples
    from eveservices.menu import GetMenuService
    inv = sm.GetService('invCache')
    slot_flags = set(range(11, 35)) | set(range(92, 100)) | set(range(125, 133))
    def hangar_ships():
        return [r for r in inv.GetInventory(const.containerHangar).List(const.flagHangar) if r.categoryID == 6 and r.singleton and r.groupID != 29]
    def fitted_count(shipID):
        listed = safe(lambda: inv.GetInventoryFromId(shipID).List())
        return len([x for x in listed if getattr(x, 'flagID', None) in slot_flags]) if isinstance(listed, list) else str(listed)[:80]
    def menu_of(rec):
        menu = safe(lambda: CreateMenuDataFromRawTuples(GetMenuService().InvItemMenu([(rec, 0, None)])))
        return [entry_data(e) if e is not None else None for e in menu.GetEntries()] if hasattr(menu, 'GetEntries') else str(menu)[:200]
    home = session.shipid
    out = {'home': home, 'station': session.stationid}
    ships = hangar_ships()
    home_rec = [r for r in ships if r.itemID == home]
    home_type = home_rec[0].typeID if home_rec else None
    target = [r for r in ships if r.itemID != home and r.typeID == home_type]
    if not home_rec or not target:
        out['fixtureError'] = 'no second hangar ship of the flown type'
        return out
    target = target[0]
    out['fit'] = str(safe(lambda: sm.RemoteSvc('slash').SlashCmd('/fit me 2873')))[:120]
    blue.synchro.SleepWallclock(3000)
    out['fittedOnHome'] = fitted_count(home)
    try:
        safe(lambda: sm.GetService('station').TryActivateShip(target))
        out['boarded'] = wait_for(lambda: session.shipid == target.itemID, tries=40)
        blue.synchro.SleepWallclock(2500)
        ships = hangar_ships()
        fitted = [r for r in ships if r.itemID == home]
        bare = [r for r in ships if r.itemID not in (home, target.itemID) and fitted_count(r.itemID) == 0][:1]
        out['fitted'] = {'itemID': home, 'n': fitted_count(home), 'menu': menu_of(fitted[0])} if fitted else None
        out['bare'] = {'itemID': bare[0].itemID, 'menu': menu_of(bare[0])} if bare else None
    finally:
        ships = hangar_ships()
        back = [r for r in ships if r.itemID == home]
        if back and session.shipid != home:
            safe(lambda: sm.GetService('station').TryActivateShip(back[0]))
        out['backHome'] = wait_for(lambda: session.shipid == home, tries=40)
        out['fittedLeft'] = fitted_count(home)
    return out

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
