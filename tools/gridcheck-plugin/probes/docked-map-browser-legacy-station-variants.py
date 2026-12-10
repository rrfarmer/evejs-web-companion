"""Measure the 3724492 Map Browser station rules with disposable map records."""
import blue
from carbonui.control.contextMenu.menuDataFactory import CreateMenuDataFromRawTuples
from carbonui.uicore import uicore
from eve.client.script.ui.shared.maps.browserwindow import MapBrowserWnd
from eve.common.script.sys.idCheckers import IsDeprecatedStation
from utillib import KeyVal


class StationCatalogue(object):
    def __init__(self, underlying, extra):
        self.underlying = underlying
        self.extra = extra

    def __contains__(self, key):
        return key in self.extra or key in self.underlying

    def Get(self, key):
        return self.extra[key] if key in self.extra else self.underlying.Get(key)

    def __getattr__(self, name):
        return getattr(self.underlying, name)


station_id = session.stationid
system_id = session.solarsystemid2
active = sm.RemoteSvc('map').GetStationInfo()
source = cfg.stations.Get(station_id)
historic = set(row.stationID for row in cfg.oldStations)
active_ids = set(row.stationID for row in active)
deprecated_types = (21642, 21644, 21645, 21646, 12242, 12294, 12295)
projected = [(61999998, source.stationTypeID)] + list(zip(xrange(61999990, 61999997), deprecated_types))
if any(item_id in historic or item_id in active_ids for item_id, _ in projected):
    raise RuntimeError('Projected fixture ID overlaps a real station')
catalogue = cfg.stations
window = None
rows = []
try:
    uicore.cmd.OpenMapBrowser(system_id)
    for _ in xrange(100):
        window = MapBrowserWnd.GetIfOpen()
        if window and len(window.sr.browser.children) == 4 and not window.sr.browser.loadingMap:
            break
        blue.synchro.SleepWallclock(100)
    else:
        raise RuntimeError('Map Browser did not load')
    chart = next(child for child in window.sr.browser.children[3].children if getattr(child, 'drawlevel', None) == 4)
    actual, inside = chart.GetItemRecord(station_id)
    if not inside:
        raise RuntimeError('Expected the active control in the live Map Browser')
    mapitems = chart.mapitems
    get_pick = chart.GetPick
    cfg.stations = StationCatalogue(catalogue, {
        item_id: KeyVal(stationID=item_id, stationTypeID=type_id, solarSystemID=system_id, ownerID=source.ownerID)
        for item_id, type_id in projected
    })
    try:
        chart.mapitems = list(mapitems) + [
            KeyVal(itemID=item_id, typeID=type_id, groupID=actual.groupID, locationID=system_id,
                   itemName='Station reference %s' % item_id, x=actual.x, y=actual.y, z=actual.z)
            for item_id, type_id in projected
        ]
        for item_id, type_id in [(station_id, source.stationTypeID)] + projected:
            chart.GetPick = lambda: [item_id]
            paths = [row.GetLabelPath() for row in CreateMenuDataFromRawTuples(chart.GetMenu()).GetEntries()
                     if row is not None and row.GetLabelPath()]
            rows.append(dict(itemID=item_id, typeID=type_id, paths=paths,
                             destination=bool(sm.GetService('starmap')._IsDestinationValid(item_id))))
    finally:
        chart.GetPick = get_pick
        chart.mapitems = mapitems
finally:
    cfg.stations = catalogue
    if window:
        window.Close()

result = dict(station=station_id, system=system_id, rows=rows, active=len(active_ids), archived=len(historic),
              special=sum(row.stationID >= 61000000 for row in active),
              deprecated=sum(IsDeprecatedStation(row.stationTypeID) for row in active))
