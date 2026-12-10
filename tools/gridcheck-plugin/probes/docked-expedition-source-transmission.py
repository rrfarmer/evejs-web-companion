"""Measure the Journal close-only transmission for a source-only expedition."""
import blue
import localization
from eve.client.script.parklife.transmissionMgr import Telecom, suppress_transmission_setting
from eve.common.script.sys.rowset import Rowset
from evedungeons.client.data import GetDungeon
from utillib import KeyVal

journal = sm.GetService('journal')
live = journal.GetEscalations(1)
previous = journal.escalationRowset
suppressed_before = suppress_transmission_setting.get()
dungeon = GetDungeon(10977)
instance = 7014927
body_id = GetDungeon(120).dungeonNameID
source = KeyVal(dungeonID=10977, dungeonNameID=dungeon.dungeonNameID)
position = KeyVal(instanceID=instance, destDungeonID=None, solarSystemID=session.solarsystemid2)
record = [instance, position, source, None, body_id, blue.os.GetWallclockTime()+36000000000L]
try:
    Telecom.CloseIfOpen()
    suppress_transmission_setting.set(False)
    journal.escalationRowset = Rowset(live.header, [record])
    journal.OnEscalatingPathMessage(instance)
    for _ in xrange(40):
        popup = Telecom.GetIfOpen()
        if popup:
            break
        blue.synchro.SleepWallclock(50)
    else:
        raise RuntimeError('Source-only Journal notice did not open')
    details = dict(caption=popup.GetCaption(), header=popup.sr.header.text, body=popup.label.text,
                   button=popup.sr.bottom.FindChild('ok_dialog_button').label,
                   hasSuppress=popup.suppressCheckbox is not None,
                   travelSystem=popup.sr.solarSystemID)
    popup.suppressCheckbox.SetChecked(True)
    popup.CloseFromButton()
    journal.OnEscalatingPathMessage(instance)
    blue.synchro.SleepWallclock(150)
    suppressed = not Telecom.GetIfOpen()
finally:
    Telecom.CloseIfOpen()
    suppress_transmission_setting.set(suppressed_before)
    journal.escalationRowset = previous
result = dict(station=session.stationid, instance=instance, liveRows=len(live), nameID=dungeon.dungeonNameID,
              bodyID=body_id, details=details, suppressed=suppressed, header=list(live.header))
