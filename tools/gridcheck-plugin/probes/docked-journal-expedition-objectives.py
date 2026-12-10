"""Observe native travel and in-pocket objective chains for an awarded expedition."""

import blue
from jobboard.client import get_provider, ProviderType


def measure(chain):
    if chain is None:
        return None
    items = []
    for key, objective in chain.objectives.iteritems():
        tasks = [dict(kind=type(task).__name__, title=task.title,
                      completed=bool(task.completed), hidden=bool(task.hidden),
                      current=getattr(task, 'current_value', None), goal=getattr(task, 'goal_value', None))
                 for task in objective.get_all_tasks()]
        items.append(dict(key=key, title=getattr(objective, 'title', None),
                          active=bool(objective.is_active), hidden=bool(objective.hidden), tasks=tasks))
    return dict(id=chain.content_id, graph=chain.content_data.nodeGraph, items=items)


def observe():
    if session.charid != 140000003 or session.stationid != 60003760:
        raise RuntimeError('Start on the disposable docked Jita pilot')
    provider = get_provider(ProviderType.ESCALATION_SITES)
    rows = sm.GetService('journal').GetEscalations(1)
    row = next((item for item in rows if item.dungeon.solarSystemID == session.solarsystemid2
                and item.destDungeon.dungeonID == 10977), None)
    if row is None:
        raise RuntimeError('No owned Drone Infested Mine in Jita')
    for _ in range(70):
        job = provider.get_job(provider.get_job_id(row.instanceID))
        if job:
            break
        blue.pyos.synchro.SleepWallclock(100)
    else:
        raise RuntimeError('The native job was not loaded')

    blue.pyos.synchro.SleepWallclock(250)
    docked = measure(job.objective_chain)
    uicore.cmd.CmdExitStation()
    michelle = sm.GetService('michelle')
    for _ in range(150):
        park = michelle.GetBallpark()
        if not session.stationid and park and session.shipid and park.GetBall(session.shipid):
            break
        blue.pyos.synchro.SleepWallclock(150)
    else:
        raise RuntimeError('The native ship did not undock')

    before = measure(job.objective_chain)
    job._warp_to_location()
    tracking = sm.GetService('dungeonTracking')
    for _ in range(210):
        dungeon = tracking.current_dungeon
        if dungeon and dungeon.instance_id == row.instanceID and not sm.GetService('space').IsWarping():
            blue.pyos.synchro.SleepWallclock(500)
            return dict(pilot=session.charid, system=session.solarsystemid, instance=row.instanceID,
                        destination=row.destDungeon.dungeonID, docked=docked, before=before,
                        after=measure(job.objective_chain), roomChain=measure(dungeon.objective_chain))
        blue.pyos.synchro.SleepWallclock(150)
    raise RuntimeError('The native ship did not enter its expedition pocket')


result = observe()
