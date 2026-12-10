"""Measure the recorded retired stations on a docked native client."""

import blue
import hashlib
from eve.client.script.ui.shared.maps import starMapSvc
from eve.client.script.ui.shared.info.infoConst import DATA_BUTTONS, TAB_DESCRIPTION, TAB_LOCATION, TAB_SERVICES
from eve.common.script.sys.idCheckers import IsDeprecatedStation


def show_info(station):
    window = sm.GetService('info').ShowInfo(station.stationTypeID, station.stationID, new=1)
    if window is None:
        raise RuntimeError('Retired station Show Info did not open')
    try:
        for _ in range(70):
            content = getattr(window, 'info_content', None)
            if content and hasattr(content, 'data') and not window.isLoading:
                break
            blue.pyos.synchro.SleepWallclock(100)
        else:
            raise RuntimeError('Retired station Show Info did not finish')

        buttons = content.data.get(DATA_BUTTONS, []) or []
        waypoints = sm.GetService('starmap')
        original_route = list(waypoints.GetWaypoints())
        dialogs = []
        prompt = starMapSvc.prompt_player_fsd_dialog
        try:
            starMapSvc.prompt_player_fsd_dialog = lambda name, *args: dialogs.append([name, list(args)])
            label, callback, args, priority = buttons[0]
            callback(*args)
            next_route = list(waypoints.GetWaypoints())
        finally:
            starMapSvc.prompt_player_fsd_dialog = prompt
            if waypoints.GetWaypoints() != original_route:
                waypoints.SetWaypoints(original_route)
        return dict(description=content.data[TAB_DESCRIPTION].get('text', ''),
                    location=[node.itemID for node in content.data[TAB_LOCATION].get('items', [])],
                    services=len(content.data[TAB_SERVICES].get('items', [])),
                    actions=[entry[0] for entry in buttons],
                    originalRoute=original_route, nextRoute=next_route, dialogs=dialogs)
    finally:
        window.Close()


def measure():
    if not session.charid or not session.stationid:
        raise RuntimeError('Start on a docked pilot')
    for _ in range(40):
        if len(cfg.oldStations):
            break
        blue.pyos.synchro.SleepWallclock(150)
    else:
        raise RuntimeError('Native cfg.oldStations did not load')
    response = sm.RemoteSvc('config').GetOldStationData()
    records = sorted(response.values(), key=lambda station: station.stationID)
    active_stations = sm.RemoteSvc('map').GetStationInfo()
    active_ids = set(row.stationID for row in active_stations)
    control = sm.GetService('map').GetStation(session.stationid)
    sample = next(row for row in records if row.stationID >= 61000000 and row.stationID not in active_ids)
    static = sm.GetService('ui').GetStationStaticInfo(sample.stationID)
    current = sm.GetService('map').GetStation(sample.stationID)
    fingerprint = hashlib.sha256()
    for row in records:
        fingerprint.update((u'%s\t%s\t%s\t%s\t%s\t%s\n' % (row.stationID, row.stationName, row.stationTypeID,
                            row.solarSystemID, row.orbitID, row.ownerID)).encode('utf-8'))
    return dict(pilot=session.charid, dockedAt=session.stationid, nativeCount=len(cfg.oldStations),
                columns=list(response.columns), digest=fingerprint.hexdigest(),
                special=sum(row.stationID >= 61000000 for row in records),
                deprecated=sum(IsDeprecatedStation(row.stationTypeID) for row in records),
                activeCount=len(active_ids), currentControl=control.stationID,
                sample=dict(id=sample.stationID, typeID=static.stationTypeID, system=static.solarSystemID,
                            name=cfg.evelocations.Get(sample.stationID).name, current=current is not None,
                            position=[static.x, static.y, static.z], info=show_info(sample)))


result = measure()
