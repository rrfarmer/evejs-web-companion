"""Observe the Journal's forced second read when a notice names an absent row."""
import blue
from eve.client.script.parklife.transmissionMgr import Telecom, suppress_transmission_setting
from eve.common.script.sys.rowset import Rowset
from evedungeons.client.data import GetDungeon
from utillib import KeyVal


def observe():
    if not session.stationid or Telecom.GetIfOpen():
        raise RuntimeError('Expected a docked pilot with no open transmission')
    journal = sm.GetService('journal')
    live = journal.GetEscalations(1)
    suppressed_before = suppress_transmission_setting.get()
    instance = 7014944
    dungeon = GetDungeon(10977)
    position = KeyVal(instanceID=instance, destDungeonID=10977, solarSystemID=session.solarsystemid2)
    destination = KeyVal(dungeonID=10977, dungeonNameID=dungeon.dungeonNameID)
    expiry = blue.os.GetWallclockTime() + 36000000000L
    narration = GetDungeon(2413).dungeonNameID
    available = Rowset(live.header, [[instance, position, None, destination, narration, expiry]])
    empty = Rowset(live.header, [])
    calls = []
    def read(force=0):
        calls.append(force)
        return available if force else empty
    journal.GetEscalations = read
    try:
        suppress_transmission_setting.set(False)
        journal.OnEscalatingPathMessage(instance)
        for _ in xrange(60):
            popup = Telecom.GetIfOpen()
            if popup and popup.label.text:
                break
            blue.synchro.SleepWallclock(50)
        else:
            raise RuntimeError('Expected a native transmission after the forced read')
        body = unicode(popup.label.text)
        found_requests = list(calls)
        Telecom.CloseIfOpen()
        del calls[:]
        journal.OnEscalatingPathMessage(instance + 1)
        blue.synchro.SleepWallclock(200)
        return dict(station=session.stationid, liveRows=len(live), body=body, narration=narration,
                    foundRequests=found_requests, missingRequests=calls, missingPopup=bool(Telecom.GetIfOpen()))
    finally:
        del journal.GetEscalations
        Telecom.CloseIfOpen()
        suppress_transmission_setting.set(suppressed_before)


result = observe()
