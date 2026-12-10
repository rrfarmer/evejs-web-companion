"""Measure Resource Wars nearest-store reads across Wallet faction selections."""
from carbonui.primitives.container import Container
from eve.client.script.ui.shared.neocom.wallet.panels.personal.lpPanel import LPBalancePanel
from npcs.npccorporations import get_corporation_faction_id


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    system = session.solarsystemid2
    remote = sm.RemoteSvc
    live = dict(remote('RWManager').get_closest_rw_stations(system))
    caldari, amarr = 1000284, 1000283
    navy = 1000035
    stations = (60003760, 60015021)
    reads = []

    class ResourceWars(object):
        def get_closest_rw_stations(self, system_id):
            reads.append(system_id)
            station = stations[0] if len(reads) <= 2 else stations[1]
            return {caldari: station, amarr: stations[1]}

    service = ResourceWars()
    host = Container(parent=uicore.layer.main, width=620, height=320)
    panel = LPBalancePanel(parent=host)
    panel.GetMyLoyaltyPointsData = lambda: [(caldari, 25), (amarr, 45), (navy, 65)]
    try:
        sm.RemoteSvc = lambda name, *args, **kwargs: service if name == 'RWManager' else remote(name, *args, **kwargs)
        panel.PopulateFactionCombo()
        scopes = dict((issuer, get_corporation_faction_id(issuer)) for issuer in (caldari, amarr, navy))
        options = [entry.returnValue for entry in panel.factionCombo.GetSelectableEntries()]
        steps = []
        for faction in [0] + [faction for faction in (500001, 500003) if faction in options] + [0]:
            before = len(reads)
            if not panel.factionCombo.SelectItemByValue(faction):
                raise RuntimeError('Expected a selectable Wallet faction')
            panel.OnFactionCombo()
            rows = sorted([[node.corpID, node.nearestDockableLocationID] for node in panel.scroll.GetNodes()])
            steps.append(dict(faction=faction, rows=rows, reads=reads[before:]))
        return dict(station=session.stationid, system=system, liveCount=len(live),
                    scopes=scopes, options=options, steps=steps)
    finally:
        sm.RemoteSvc = remote
        host.Close()


result = observe()
