"""Observe live expedition rows and their native notification window while docked."""

import blue
from eve.client.script.parklife.transmissionMgr import Telecom


def observe():
    if not session.charid or not session.stationid:
        raise RuntimeError('Start on a docked pilot')
    journal = sm.GetService('journal')
    rowset = journal.GetEscalations(1)
    rows = []
    for row in rowset:
        rows.append(dict(
            instanceID=row.instanceID,
            dungeonInstanceID=row.dungeon.instanceID,
            solarSystemID=row.dungeon.solarSystemID,
            sourceDungeonID=row.srcDungeon.dungeonID,
            destinationDungeonID=row.destDungeon.dungeonID,
            journalEntryTemplateID=row.journalEntryTemplateID,
            expiryTime=str(row.expiryTime),
        ))
    window = Telecom.GetIfOpen()
    if rows and not window:
        for _ in range(20):
            blue.pyos.synchro.SleepWallclock(100)
            window = Telecom.GetIfOpen()
            if window:
                break
    notification = None
    if window:
        notification = dict(caption=window.GetCaption(), title=window.sr.header.text,
                            text=window.label.text)
    return dict(pilot=session.charid, station=session.stationid, header=list(rowset.header),
                rows=rows, notification=notification)


result = observe()
