"""Follow a staged Scout Outpost expedition through the native Opportunities action."""
import blue
from jobboard.client import get_provider, ProviderType


def observe():
    if session.charid != 140000003 or session.stationid != 60012607:
        raise RuntimeError('Expected the disposable Arnon pilot')
    station = session.stationid
    system = session.solarsystemid2
    journal = sm.GetService('journal')
    rows = [row for row in journal.GetEscalations(1)
            if row.destDungeon and row.destDungeon.dungeonID == 2400 and row.dungeon.solarSystemID == system]
    if len(rows) != 1:
        raise RuntimeError('Expected one Scout Outpost expedition in Arnon')
    row = rows[0]
    provider = get_provider(ProviderType.ESCALATION_SITES)
    for _ in xrange(70):
        job = provider.get_job(provider.get_job_id(row.instanceID))
        if job:
            break
        blue.pyos.synchro.SleepWallclock(100)
    else:
        raise RuntimeError('The native expedition job did not load')

    uicore.cmd.CmdExitStation()
    michelle = sm.GetService('michelle')
    for _ in xrange(150):
        park = michelle.GetBallpark()
        if not session.stationid and park and session.shipid and park.GetBall(session.shipid):
            break
        blue.pyos.synchro.SleepWallclock(150)
    else:
        raise RuntimeError('The native pilot did not undock')

    tracking = sm.GetService('dungeonTracking')
    job._warp_to_location()
    for _ in xrange(210):
        dungeon = tracking.current_dungeon
        if dungeon and dungeon.instance_id == row.instanceID:
            return dict(pilot=session.charid, station=station, system=session.solarsystemid,
                        source=row.srcDungeon.dungeonID, message=row.journalEntryTemplateID,
                        instance=row.instanceID, destination=row.destDungeon.dungeonID,
                        arrivedInstance=dungeon.instance_id, arrivedDungeon=dungeon.dungeon_id,
                        room=getattr(dungeon, 'room_id', None))
        blue.pyos.synchro.SleepWallclock(150)
    raise RuntimeError('The native pilot did not enter the Scout Outpost')


result = observe()
