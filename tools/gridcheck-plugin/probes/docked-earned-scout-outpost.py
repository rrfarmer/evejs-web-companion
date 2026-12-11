"""Read an externally earned Scout Outpost expedition from the native docked Journal."""
import blue
from eve.client.script.parklife.transmissionMgr import Telecom, suppress_transmission_setting


def observe():
    if session.charid != 140000002 or session.stationid != 60003760:
        raise RuntimeError('Expected the disposable Jita pilot')
    journal = sm.GetService('journal')
    rows = [row for row in journal.GetEscalations(1)
            if row.destDungeon and row.destDungeon.dungeonID == 2400
            and row.dungeon.solarSystemID != session.solarsystemid2]
    if len(rows) != 1:
        raise RuntimeError('Expected exactly one remote Scout Outpost award')
    row = rows[0]
    previous = suppress_transmission_setting.get()
    try:
        suppress_transmission_setting.set(False)
        journal.OnEscalatingPathMessage(row.instanceID)
        for _ in xrange(80):
            popup = Telecom.GetIfOpen()
            if popup:
                return dict(pilot=session.charid, station=session.stationid, instance=row.instanceID,
                            destination=row.destDungeon.dungeonID, system=row.dungeon.solarSystemID,
                            source=row.srcDungeon.dungeonID, message=row.journalEntryTemplateID,
                            expiry=str(row.expiryTime), title=unicode(popup.sr.header.text), text=unicode(popup.label.text))
            blue.synchro.SleepWallclock(50)
        raise RuntimeError('Scout Outpost transmission did not appear')
    finally:
        Telecom.CloseIfOpen()
        suppress_transmission_setting.set(previous)


result = observe()
