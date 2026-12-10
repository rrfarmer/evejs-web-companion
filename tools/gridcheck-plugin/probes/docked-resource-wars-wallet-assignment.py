"""Read native LP Store links with a projected Resource Wars assignment."""
import re
from carbonui.control.label import LabelCore
from utillib import KeyVal
from eve.client.script.ui.shared.neocom.wallet.panels.personal.lpPanel import LPEntry


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    store = sm.GetService('lpstore')
    original = sm.RemoteSvc
    issuers = (1000283, 1000284, 1000285, 1000286)
    live = dict(original('RWManager').get_closest_rw_stations(session.solarsystemid2))
    requested = []

    class ProjectedResourceWars(object):
        def get_closest_rw_stations(self, system):
            requested.append(system)
            return {1000284: 60003760, 1000285: 60015021}

    def remote(name, *args, **kwargs):
        return ProjectedResourceWars() if name == 'RWManager' else original(name, *args, **kwargs)

    def menu_key(entry):
        label = entry[0] if isinstance(entry, (tuple, list)) else entry.text
        return getattr(label, 'labelPath', None) or unicode(label)

    try:
        sm.RemoteSvc = remote
        addresses = [store.GetNearestDockableWithLPStoreForCorp(issuer) for issuer in issuers]
    finally:
        sm.RemoteSvc = original
    rows = []
    for issuer, location in zip(issuers, addresses):
        if location is None:
            rows.append(dict(issuer=issuer, location=None, link=None, label=None, menu=[]))
            continue
        markup = LPEntry._GetStationName.im_func(None, location)
        match = re.match(r'<url=(showinfo:\d+//\d+)>(.*)</url>', markup)
        if not match:
            raise RuntimeError('Expected a station Show Info link')
        url, label = match.groups()
        dragged = LabelCore.GetDragData.im_func(KeyVal(_dragLinkData=(label, url)))[0]
        entries = sm.GetService('link').get_menu(url) or []
        rows.append(dict(issuer=issuer, location=location, link=url, label=label,
                         drag=dict(url=dragged.url, text=dragged.displayText),
                         menu=[menu_key(entry) for entry in entries if entry]))
    return dict(station=session.stationid, live=live, systems=requested, rows=rows)


result = observe()