"""Read the installed OrderEntry Location menu for a live disposable Upwell venue."""
import re
import blue
from carbonui.control.contextMenu.menuDataFactory import CreateMenuDataFromRawTuples
from eve.client.script.ui.shared.market.orders import OrderEntry
from menucheckers.celestialCheckers import CelestialChecker
from utillib import KeyVal

TRAVEL = 'UI/Fleet/FleetBroadcast/Commands/BroadcastTravelTo'

def wait_for(condition, description):
    for tick in range(100):
        if condition():
            return
        blue.pyos.synchro.SleepWallclock(150)
    raise RuntimeError('Session did not reach ' + description)

def menu_for(structure, system, type_id=34, execute_travel=False):
    order = KeyVal(charID=session.charid, typeID=type_id, stationID=structure, solarSystemID=system)
    projected_entry = KeyVal(sr=KeyVal(node=KeyVal(order=order)), OnClick=lambda: None,
                             CancelOffer=lambda *args: None, ModifyPrice=lambda *args: None)
    root = CreateMenuDataFromRawTuples(OrderEntry.GetMenu.im_func(projected_entry))
    location = next((r for r in root.GetEntries() if r and r.GetLabelPath() == 'UI/Common/Location'), None)
    rows = [] if not location else [r for r in location.GetSubMenuData().GetEntries() if r and r.GetLabelPath()]
    travel = next((r for r in rows if r.GetLabelPath() == TRAVEL), None)
    refusal = None
    if execute_travel and travel:
        try:
            travel.ExecuteFunction()
        except UserError as error:
            refusal = error.msg
    return dict(location=bool(location), paths=[r.GetLabelPath() for r in rows],
                labels=[r.GetText() for r in rows], travel_refusal=refusal)

if not session.stationid or session.fleetid:
    raise RuntimeError('Run as a fleetless NPC-docked pilot in a disposable world')
station, system = session.stationid, session.solarsystemid2
slash, fleet = sm.RemoteSvc('slash'), sm.GetService('fleet')
structure = None
result = {}
try:
    response = str(slash.SlashCmd('/upwell seed astrahus CodexMarketMenu13896'))
    match = re.search(r'(?<!\d)\d{10,}(?!\d)', response)
    if not match:
        raise RuntimeError('Upwell staging failed: ' + response)
    structure = long(match.group(0))
    at_npc = menu_for(structure, system)
    fleet.CreateFleet()
    wait_for(lambda: session.fleetid and session.charid in fleet.members, 'the newly formed fleet')
    fleet_at_npc = menu_for(structure, system, execute_travel=True)
    slash.SlashCmd('/tr me %d' % structure)
    wait_for(lambda: session.structureid == structure, 'the seeded structure')
    at_venue = menu_for(structure, system, execute_travel=True)
    plex = menu_for(structure, system, type_id=44992)
    # Apply the two eligibility inputs to the live directory result and menu builder.
    checker = sm.GetService('menu').sessionChecker
    original_manager = checker.IsStationManager
    original_owner = CelestialChecker.IsStructureOwnedByMyCorp
    try:
        checker.IsStationManager = lambda: True
        CelestialChecker.IsStructureOwnedByMyCorp = lambda self: self.item.itemID == structure
        station_manager = menu_for(structure, system)
    finally:
        checker.IsStationManager = original_manager
        CelestialChecker.IsStructureOwnedByMyCorp = original_owner
    result.update(station=station, system=system, structure=structure, npc=at_npc,
                  fleet_npc=fleet_at_npc, venue=at_venue, plex=plex, station_manager=station_manager)
finally:
    if structure:
        if session.structureid == structure:
            result['return_request'] = str(slash.SlashCmd('/tr me %d' % station))
            try:
                wait_for(lambda: session.stationid == station, 'the original station')
            except RuntimeError as error:
                result['cleanup_deferred'] = str(error)
        if session.structureid != structure:
            result['removal'] = str(slash.SlashCmd('/upwell remove %d' % structure))
    if session.fleetid:
        fleet.LeaveFleet()
