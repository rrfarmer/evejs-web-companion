"""Follow a private same-system expedition from its native Opportunities job."""

import blue
from jobboard.client import get_provider, ProviderType


def observe():
    if session.charid != 140000003 or session.stationid != 60012607:
        raise RuntimeError('Start on the disposable Arnon pilot')
    origin = session.stationid
    system_id = session.solarsystemid2
    provider = get_provider(ProviderType.ESCALATION_SITES)
    rows = sm.GetService('journal').GetEscalations(1)
    local = [row for row in rows if row.dungeon.solarSystemID == system_id]
    if len(local) != 1:
        raise RuntimeError('Expected one awarded expedition in Arnon')
    row = local[0]
    for _ in range(70):
        job = provider.get_job(provider.get_job_id(row.instanceID))
        if job:
            break
        blue.pyos.synchro.SleepWallclock(100)
    else:
        raise RuntimeError('The native job was not loaded')

    uicore.cmd.CmdExitStation()
    michelle = sm.GetService('michelle')
    for _ in range(150):
        park = michelle.GetBallpark()
        if not session.stationid and park and session.shipid and park.GetBall(session.shipid):
            break
        blue.pyos.synchro.SleepWallclock(150)
    else:
        raise RuntimeError('The native ship did not undock')

    tracking = sm.GetService('dungeonTracking')
    job._warp_to_location()
    for _ in range(210):
        dungeon = tracking.current_dungeon
        if dungeon and dungeon.instance_id == row.instanceID:
            return dict(pilot=session.charid, station=origin, system=session.solarsystemid,
                        instance=row.instanceID, destination=row.destDungeon.dungeonID,
                        arrivedInstance=dungeon.instance_id, arrivedDungeon=dungeon.dungeon_id,
                        docked=bool(session.stationid))
        blue.pyos.synchro.SleepWallclock(150)
    raise RuntimeError('The native ship did not enter its expedition pocket')


result = observe()
