"""Read repeated Journal transmissions with an unchanged expedition row."""
import blue
from eve.client.script.parklife.transmissionMgr import Telecom, suppress_transmission_setting
from eve.common.script.sys.rowset import Rowset
from evedungeons.client.data import GetDungeon
from utillib import KeyVal


def observe():
    if not session.stationid or Telecom.GetIfOpen():
        raise RuntimeError('Expected a docked pilot with no transmission')
    journal = sm.GetService('journal')
    live = journal.GetEscalations(1)
    old = journal.escalationRowset
    suppressed_before = suppress_transmission_setting.get()
    instance = 7014952
    dest = GetDungeon(10977)
    position = KeyVal(instanceID=instance, destDungeonID=10977, solarSystemID=session.solarsystemid2)
    fixture = Rowset(live.header, [[instance, position, None,
        KeyVal(dungeonID=10977, dungeonNameID=dest.dungeonNameID),
        GetDungeon(2413).dungeonNameID, blue.os.GetWallclockTime() + 36000000000L]])
    requests = []
    windows = []

    def read(force=0):
        requests.append(force)
        return fixture

    try:
        journal.GetEscalations = read
        suppress_transmission_setting.set(False)
        for index in xrange(3):
            if index == 2:
                Telecom.CloseIfOpen()
            journal.OnEscalatingPathMessage(instance)
            for _ in xrange(50):
                popup = Telecom.GetIfOpen()
                if popup and popup.label.text:
                    break
                blue.synchro.SleepWallclock(50)
            else:
                raise RuntimeError('Expected a native repeat transmission')
            if index == 0:
                first = popup
            windows.append(dict(body=unicode(popup.label.text), reused=popup is first))
        return dict(station=session.stationid, liveRows=len(live), instance=instance,
                    requests=requests, windows=windows)
    finally:
        del journal.GetEscalations
        journal.escalationRowset = old
        Telecom.CloseIfOpen()
        suppress_transmission_setting.set(suppressed_before)


result = observe()