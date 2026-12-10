"""Observe native Journal refresh and transmission reuse across expedition instances."""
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
    previous = journal.escalationRowset
    suppressed_before = suppress_transmission_setting.get()
    expiry = blue.os.GetWallclockTime() + 36000000000L
    dungeon = GetDungeon(10977)
    dest = KeyVal(dungeonID=10977, dungeonNameID=dungeon.dungeonNameID)
    first, second = 7014942, 7014943
    requests = []
    states = []
    def row(instance, narrative):
        pos = KeyVal(instanceID=instance, destDungeonID=10977, solarSystemID=session.solarsystemid2)
        return [instance, pos, None, dest, narrative, expiry]
    old = Rowset(live.header, [row(first, GetDungeon(120).dungeonNameID)])
    updated = Rowset(live.header, [row(first, GetDungeon(2413).dungeonNameID), row(second, GetDungeon(2413).dungeonNameID)])
    def read(force=0):
        requests.append(force)
        if force:
            journal.escalationRowset = updated
        return journal.escalationRowset
    original = None
    try:
        suppress_transmission_setting.set(False)
        journal.escalationRowset = old
        journal.GetEscalations = read
        for instance in (first, second):
            if instance == second:
                journal.OnEscalatingPathChange()
            journal.OnEscalatingPathMessage(instance)
            for _ in xrange(60):
                popup = Telecom.GetIfOpen()
                if popup and (not states or popup.label.text != states[-1]['body']):
                    break
                blue.synchro.SleepWallclock(50)
            else:
                raise RuntimeError('Expected native transmission')
            states.append(dict(instance=instance, body=unicode(popup.label.text), reused=popup is original))
            if original is None:
                original = popup
        return dict(station=session.stationid, liveRows=len(live), requests=requests, states=states)
    finally:
        del journal.GetEscalations
        journal.escalationRowset = previous
        Telecom.CloseIfOpen()
        suppress_transmission_setting.set(suppressed_before)


result = observe()
