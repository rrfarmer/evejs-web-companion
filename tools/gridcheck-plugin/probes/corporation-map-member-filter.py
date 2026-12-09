"""Read the native corporation map response and the filter's counts and hints."""
from eve.client.script.ui.shared.mapView.filters.mapFilterCorpMembers import MapFilterMyCorpMembers


def observe():
    rows = sm.RemoteSvc('map').GetMyExtraMapInfo() or []
    member_filter = MapFilterMyCorpMembers(filterID=MapFilterMyCorpMembers.filter_id)
    systems = member_filter.dataBySolarSystemID
    return dict(pilot=session.charid, corporation=session.corpid,
                station=session.stationid, solarSystem=session.solarsystemid,
                rows=sorted((row.characterID, row.locationID) for row in rows),
                systems=[dict(location=location, count=data.amount_value,
                              hint=unicode(member_filter.GetSystemHint(location) or ''))
                         for location, data in sorted(systems.items())])


result = observe()
