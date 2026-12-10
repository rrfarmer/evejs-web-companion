"""Distinguish installed dungeon descriptions from current Journal award narratives."""
import localization
from evedungeons.client.data import GetDungeon

if not session.charid or not session.stationid:
    raise RuntimeError('Start on a docked observer')


def measure_dungeon(dungeon_id):
    dungeon = GetDungeon(dungeon_id)
    name_id = dungeon.dungeonNameID
    description_id = getattr(dungeon, 'descriptionID', None)
    title = localization.GetByMessageID(name_id) if name_id else ''
    description = localization.GetByMessageID(description_id) if description_id else ''
    return dict(dungeonID=dungeon_id, archetypeID=dungeon.archetypeID, nameID=name_id,
                descriptionID=description_id, title=title, descriptionLength=len(description),
                hasJournalEntryTemplate=hasattr(dungeon, 'journalEntryTemplateID'))


def measure_awards():
    rows = sm.GetService('journal').GetEscalations(force=1)
    awards = []
    for row in rows:
        name_id = getattr(row.destDungeon, 'dungeonNameID', None)
        text_id = row.journalEntryTemplateID
        awards.append(dict(instanceID=row.instanceID, destinationID=getattr(row.dungeon, 'destDungeonID', None),
                           nameID=name_id, journalEntryTemplateID=text_id,
                           textLength=len(localization.GetByMessageID(text_id)) if text_id else 0))
    return list(rows.header), awards


header, awards = measure_awards()
result = dict(pilot=session.charid, station=session.stationid, header=header, awards=awards,
              dungeons=[measure_dungeon(dungeon_id) for dungeon_id in (120, 2413, 10977)],
              duplicateTitle=localization.GetByMessageID(713713) == localization.GetByMessageID(713715))
