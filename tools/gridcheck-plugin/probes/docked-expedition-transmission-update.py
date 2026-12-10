"""Measure revised expedition notices for the same instance in the native Journal."""
import blue
from eve.client.script.parklife.transmissionMgr import Telecom, suppress_transmission_setting
from eve.common.script.sys.rowset import Rowset
from evedungeons.client.data import GetDungeon
from utillib import KeyVal

journal = sm.GetService('journal')
live = journal.GetEscalations(1)
previous = journal.escalationRowset
suppressed_before = suppress_transmission_setting.get()
instance = 7014929
dungeon = GetDungeon(10977)
destination = KeyVal(dungeonID=10977, dungeonNameID=dungeon.dungeonNameID)
position = KeyVal(instanceID=instance, destDungeonID=10977, solarSystemID=session.solarsystemid2)
expiry = blue.os.GetWallclockTime() + 36000000000L
states = []
try:
    Telecom.CloseIfOpen()
    suppress_transmission_setting.set(False)
    for narrative in [GetDungeon(120).dungeonNameID, GetDungeon(2413).dungeonNameID]:
        journal.escalationRowset = Rowset(live.header, [[instance, position, None, destination, narrative, expiry]])
        journal.OnEscalatingPathMessage(instance)
        for _ in xrange(80):
            popup = Telecom.GetIfOpen()
            if popup and (not states or popup.label.text != states[-1]['body']):
                break
            blue.synchro.SleepWallclock(50)
        else:
            raise RuntimeError('The revised transmission was not shown')
        states.append(dict(title=popup.sr.header.text, body=popup.label.text, narrative=narrative,
                           window=popup.GetCaption(), retained=bool(len(states) and first is popup)))
        if len(states) == 1:
            first = popup
finally:
    Telecom.CloseIfOpen()
    suppress_transmission_setting.set(suppressed_before)
    journal.escalationRowset = previous
result = dict(station=session.stationid, instance=instance, liveRows=len(live), nameID=dungeon.dungeonNameID, states=states)
