"""Read the live docked expedition rowset consumed by Journal and Agency."""

from jobboard.client.feature_flag import are_escalation_sites_in_job_board_available


def measure():
    if not session.charid or not session.stationid:
        raise RuntimeError('Start on a docked pilot')

    journal = sm.GetService('journal')
    current = journal.GetEscalations(force=1)
    rows = []
    for row in current:
        rows.append(dict(
            instanceID=row.instanceID,
            dungeonInstanceID=getattr(row.dungeon, 'instanceID', None),
            destinationDungeonID=getattr(row.dungeon, 'destDungeonID', None),
            solarSystemID=getattr(row.dungeon, 'solarSystemID', None),
            sourceNameID=getattr(row.srcDungeon, 'dungeonNameID', None),
            destinationNameID=getattr(row.destDungeon, 'dungeonNameID', None),
            journalEntryTemplateID=row.journalEntryTemplateID,
            expiryTime=str(row.expiryTime) if row.expiryTime is not None else None,
        ))

    return dict(
        pilot=session.charid,
        station=session.stationid,
        rowset=type(current).__name__,
        columns=list(current.header),
        rows=rows,
        cached=journal.GetEscalations() is current,
        jobBoardAvailable=are_escalation_sites_in_job_board_available(),
    )


result = measure()
