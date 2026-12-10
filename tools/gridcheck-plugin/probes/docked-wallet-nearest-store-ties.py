"""Read live Wallet LP store tie-breaks on the standard native route graph."""
from collections import defaultdict


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    source = session.solarsystemid2
    station_service = sm.RemoteSvc('stationSvc')
    lp = sm.GetService('lpstore')
    path = sm.GetService('clientPathfinderService')
    samples = []
    corporations = [1000002, 1000012, 1000014, 1000020, 1000025, 1000035, 1000043, 1000051,
                    1000080, 1000097, 1000107, 1000125, 1000130, 1000162]
    jumps = {}
    for corporation in corporations:
        stations = list(station_service.GetStationsForOwner(corporation))
        groups = defaultdict(list)
        for station in stations:
            groups[station.solarSystemID].append(station.stationID)
            if station.solarSystemID not in jumps:
                jumps[station.solarSystemID] = path.GetJumpCount(source, station.solarSystemID)
        if not groups:
            continue
        min_jumps = min(jumps[system] for system in groups)
        tied = [(system, station_ids) for system, station_ids in groups.iteritems() if jumps[system] == min_jumps]
        samples.append(dict(issuer=corporation, closest=lp.GetNearestDockableWithLPStoreForCorp(corporation),
                            minimum=min_jumps, tied=tied,
                            orderedIDs=[station.stationID for station in stations]))
    assignments = sm.RemoteSvc('RWManager').get_closest_rw_stations(source)
    return dict(station=session.stationid, system=source, liveResourceWars=len(assignments), samples=samples)


result = observe()
