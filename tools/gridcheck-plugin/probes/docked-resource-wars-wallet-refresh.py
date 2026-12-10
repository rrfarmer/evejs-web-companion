"""Measure whether the Wallet retains a stale Resource Wars link during a refresh."""
import blue
import uthread2
from carbonui.primitives.container import Container
from eve.client.script.ui.shared.neocom.wallet.panels.personal.lpPanel import LPBalancePanel


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    original = sm.RemoteSvc
    live = dict(original('RWManager').get_closest_rw_stations(session.solarsystemid2))
    issuer = 1000284
    stations = [60003760, 60015021]
    requests = []
    started = []
    release = []

    class ResourceWars(object):
        def get_closest_rw_stations(self, system_id):
            index = len(requests)
            requests.append(system_id)
            if index == 1:
                started.append(True)
                for _ in xrange(150):
                    if release:
                        break
                    blue.pyos.synchro.SleepWallclock(20)
                else:
                    raise RuntimeError('Resource Wars reply was not released')
            return {issuer: stations[min(index, 1)]}

    service = ResourceWars()
    root = Container(parent=uicore.layer.main, width=560, height=320)
    panel = LPBalancePanel(parent=root)
    panel.GetMyLoyaltyPointsData = lambda: [(issuer, 25)]
    panel.PopulateFactionCombo()

    def read():
        return [node.nearestDockableLocationID for node in panel.scroll.GetNodes()]

    try:
        sm.RemoteSvc = lambda name, *args, **kwargs: service if name == 'RWManager' else original(name, *args, **kwargs)
        panel.PopulateScroll()
        before = read()
        uthread2.StartTasklet(panel.PopulateScroll)
        for _ in xrange(100):
            if started:
                break
            blue.pyos.synchro.SleepWallclock(20)
        else:
            raise RuntimeError('Expected a pending Wallet location refresh')
        pending = read()
        release.append(True)
        for _ in xrange(100):
            if read() == stations[1:]:
                break
            blue.pyos.synchro.SleepWallclock(20)
        else:
            raise RuntimeError('Expected the refreshed site')
        return dict(station=session.stationid, system=session.solarsystemid2, live=live, requests=requests,
                    issuer=issuer, before=before, pending=pending, after=read())
    finally:
        if not release:
            release.append(True)
        sm.RemoteSvc = original
        root.Close()


result = observe()
