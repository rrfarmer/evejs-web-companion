"""Inventory the pinned client dungeon records for natural expedition award data."""
from evedungeons.client import data as dungeon_data
from jobboard.client.features.dungeons.escalation_sites.provider import EscalationSitesProvider
from utillib import KeyVal


def retention():
    tracker = sm.GetService('dungeonTracking')
    old = tracker.current_dungeon
    instance = 7014969
    other = instance + 1
    removed = []
    untracked = []
    provider = EscalationSitesProvider.__new__(EscalationSitesProvider)
    provider._jobs = dict((ident, KeyVal(instance_id=ident, on_remove=lambda: None))
                          for ident in (instance, other))
    provider._job_storage = KeyVal(remove_job=lambda ident: removed.append(ident))
    provider.get_tracked_job_ids = lambda: (instance, other)
    provider.remove_tracked_job = lambda job: untracked.append(job.instance_id)
    provider.on_job_removed = lambda job: None
    try:
        tracker.current_dungeon = KeyVal(instance_id=instance)
        provider._remove_job(instance)
        provider._remove_job(other)
        inside = sorted(provider._jobs)
        tracker.current_dungeon = None
        provider._remove_job(instance)
        return dict(inside=inside, outside=sorted(provider._jobs), removed=removed, untracked=untracked)
    finally:
        tracker.current_dungeon = old


def public_fields(obj):
    if obj is None:
        return []
    return sorted(key for key in dir(obj) if not key.startswith('_') and not callable(getattr(obj, key, None)))


def shape(obj):
    fields = public_fields(obj)
    return dict(fields=fields,
                awardFields=[key for key in fields if any(word in key.lower() for word in
                             ('path', 'escalat', 'transmission', 'trigger', 'award', 'reward', 'destination'))])


def observe():
    dungeons = dungeon_data.GetDungeons()
    examples = []
    all_fields = set()
    room_fields = set()
    object_fields = set()
    for dungeon_id in dungeons:
        dungeon = dungeons[dungeon_id]
        all_fields.update(public_fields(dungeon))
        if dungeon_id not in (2413, 10977, 11067):
            continue
        rooms = list(dungeon.rooms.values())
        objects = [obj for room in rooms for obj in room.objects.values()]
        for room in rooms:
            room_fields.update(public_fields(room))
        for obj in objects:
            object_fields.update(public_fields(obj))
        examples.append(dict(dungeonID=dungeon_id, dungeon=shape(dungeon), rooms=len(rooms),
                             objects=len(objects),
                             objectiveID=getattr(dungeon, 'objectivesID', None)))
    journal = sm.GetService('journal').GetEscalations(1)
    return dict(station=session.stationid, dungeonCount=len(dungeons), fields=sorted(all_fields),
                roomFields=sorted(room_fields), objectFields=sorted(object_fields), examples=examples,
                liveJournalRows=len(journal), journalColumns=list(journal.header), retention=retention())


result = observe()
