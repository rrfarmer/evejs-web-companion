"""Read the installed OrderEntry Set Name path and the Triglavian Set Home Station rule on a live disposable Upwell venue."""
import re
import blue
import evetypes
import structures
from carbonui.control.contextMenu.menuDataFactory import CreateMenuDataFromRawTuples
from eve.client.script.ui.shared.market.orders import OrderEntry
from eve.client.script.ui.services.menuSvcExtras import menuFunctions
from eve.client.script.ui.util import utilWindows
from menucheckers import celestialCheckers
from menucheckers.celestialCheckers import CelestialChecker
from structures.deployment import GetStructureNamePrefix
from utillib import KeyVal

SET_NAME = 'UI/Commands/SetName'
HOME = 'UI/Menusvc/SetHomeStation'
TRIGLAVIAN = 500026


def wait_for(condition, description):
    for tick in range(100):
        if condition():
            return
        blue.pyos.synchro.SleepWallclock(150)
    raise RuntimeError('Session did not reach ' + description)


def location_rows(venue, system, type_id=34):
    order = KeyVal(charID=session.charid, typeID=type_id, stationID=venue, solarSystemID=system)
    entry = KeyVal(sr=KeyVal(node=KeyVal(order=order)), OnClick=lambda: None,
                   CancelOffer=lambda *args: None, ModifyPrice=lambda *args: None)
    root = CreateMenuDataFromRawTuples(OrderEntry.GetMenu.im_func(entry))
    location = next((r for r in root.GetEntries() if r and r.GetLabelPath() == 'UI/Common/Location'), None)
    return [] if not location else [r for r in location.GetSubMenuData().GetEntries() if r and r.GetLabelPath()]


def paths(venue, system):
    return [r.GetLabelPath() for r in location_rows(venue, system)]


def triglavian_station():
    mapSvc = sm.GetService('map')
    for systemID, info in cfg.mapSystemCache.iteritems():
        if getattr(info, 'factionID', None) != TRIGLAVIAN:
            continue
        for item in mapSvc.GetSolarsystemItems(systemID) or []:
            if getattr(item, 'groupID', None) == const.groupStation:
                return item.itemID, systemID
    return None, None


if not session.stationid or session.fleetid:
    raise RuntimeError('Run as a fleetless NPC-docked pilot in a disposable world')
station, system = session.stationid, session.solarsystemid2
slash = sm.RemoteSvc('slash')
directory = sm.GetService('structureDirectory')
structure = None
result = dict(corp=session.corpid, corprole=str(session.corprole), station=station, system=system)
try:
    response = str(slash.SlashCmd('/upwell seed astrahus CodexSetName13897'))
    match = re.search(r'(?<!\d)\d{10,}(?!\d)', response)
    if not match:
        raise RuntimeError('Upwell staging failed: ' + response)
    structure = long(match.group(0))
    info = directory.GetStructureInfo(structure)
    result.update(structure=structure, owner=getattr(info, 'ownerID', None), in_space=getattr(info, 'inSpace', None),
                  type_id=getattr(info, 'typeID', None), seeded_name=cfg.evelocations.Get(structure).locationName)
    result['plain'] = paths(structure, system)
    checker = sm.GetService('menu').sessionChecker
    originals = (checker.IsStationManager, checker.IsCorpDirector, CelestialChecker.IsOwnedByMyCorp,
                 CelestialChecker.IsStructureOwnedByMyCorp, CelestialChecker.IsOwnedByMe)
    try:
        owned = lambda self: self.item.itemID == structure
        CelestialChecker.IsOwnedByMyCorp = owned
        CelestialChecker.IsStructureOwnedByMyCorp = owned
        CelestialChecker.IsOwnedByMe = lambda self: False
        checker.IsStationManager = lambda: False
        checker.IsCorpDirector = lambda: False
        result['owner_no_role'] = paths(structure, system)
        checker.IsCorpDirector = lambda: True
        result['owner_director'] = paths(structure, system)
        checker.IsCorpDirector = lambda: False
        checker.IsStationManager = lambda: True
        result['owner_manager'] = paths(structure, system)
        set_name = next((r for r in location_rows(structure, system) if r.GetLabelPath() == SET_NAME), None)
        prompts = []
        original_popup = utilWindows.NamePopup
        def popup(caption=None, label=None, setvalue='', maxLength=None, passwordChar=None, validator=None, fixedPrefix=None):
            refusals = []
            for sample in (fixedPrefix + 'ab', fixedPrefix + 'abc'):
                try:
                    validator(sample)
                    refusals.append(None)
                except UserError as error:
                    refusals.append(error.msg)
            prompts.append(dict(caption=caption, label=label, setvalue=setvalue, maxLength=maxLength,
                                prefix=fixedPrefix, refusals=refusals))
            return fixedPrefix + 'Codex  Renamed 13897'
        utilWindows.NamePopup = popup
        try:
            result['set_name_offered'] = set_name is not None
            menuFunctions._SetStructureName(structure)
            result['rename_error'] = None
        except UserError as error:
            result['rename_error'] = error.msg
        finally:
            utilWindows.NamePopup = original_popup
        result['prompts'] = prompts
        blue.pyos.synchro.SleepWallclock(1000)
        cfg.evelocations.Prime([structure])
        result['renamed'] = cfg.evelocations.Get(structure).locationName
        result['directory_name'] = getattr(directory.GetStructureInfo(structure), 'itemName', None)
        original_triglavian = celestialCheckers.IsTriglavianSystem
        celestialCheckers.IsTriglavianSystem = lambda systemID: systemID == system
        try:
            result['owner_triglavian_projection'] = paths(structure, system)
        finally:
            celestialCheckers.IsTriglavianSystem = original_triglavian
    finally:
        (checker.IsStationManager, checker.IsCorpDirector, CelestialChecker.IsOwnedByMyCorp,
         CelestialChecker.IsStructureOwnedByMyCorp, CelestialChecker.IsOwnedByMe) = originals
    pochven_station, pochven_system = triglavian_station()
    result.update(pochven_station=pochven_station, pochven_system=pochven_system,
                  pochven_paths=paths(pochven_station, pochven_system) if pochven_station else None,
                  home_station_paths=paths(station, system),
                  prefix_sample=GetStructureNamePrefix(result['type_id'], system), min_len=structures.MIN_STRUCTURE_NAME_LEN)
finally:
    if structure:
        result['removal'] = str(slash.SlashCmd('/upwell remove %d' % structure))

result = result
