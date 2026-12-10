"""Read the four docked Mercenary Tactical Operation entry states."""

import blue
import localization
from jobboard.client import get_job_board_service
from jobboard.client.features.mercenary_tactical_operations.provider import MTOJobProvider


FIXTURE_IDS = ['1483000000004000800000000000000%d' % number for number in range(1, 5)]


def snapshot(job):
    objective = job.objective_chain.objectives.get('enter_mto')
    tasks = [dict(kind=type(task).__name__, completed=bool(task.completed),
                  hidden=bool(task.hidden), buttonHidden=bool(task.is_button_hidden),
                  action=getattr(task, 'button_action', None),
                  externalID=(str(task.instance_id.external_activity_id)
                              if type(task).__name__ == 'InExternalActivitySiteTask' else None))
             for task in objective.get_all_tasks()]
    buttons = job.get_cta_buttons()
    try:
        blue.pyos.synchro.SleepWallclock(2500)
        visible = [dict(kind=type(button._objective_task).__name__, label=button.label, disabled=bool(button.disabled))
                   for button in buttons if button.display]
        return dict(system=job.solar_system_id, started=job.is_activity_started, tasks=tasks, visible=visible,
                    activeDungeon=bool(job.active_dungeon))
    finally:
        for button in buttons:
            button.Close()


def measure():
    if session.charid != 140000003 or session.stationid != 60012607:
        raise RuntimeError('Start on the disposable Arnon Mercenary Den pilot')
    provider = get_job_board_service().get_provider(MTOJobProvider.PROVIDER_ID)
    was_enabled = provider._enabled
    starmap = sm.GetService('starmap')
    previous = list(starmap.GetWaypoints())
    try:
        if not was_enabled:
            provider._update_provider_state(True)
        provider.refresh_jobs()
        for _ in range(35):
            jobs = {job._activity_id.hex: job for job in provider.get_jobs().values()
                    if job.is_available_in_browse and job._activity_id.hex in FIXTURE_IDS}
            if len(jobs) == len(FIXTURE_IDS):
                break
            blue.pyos.synchro.SleepWallclock(240)
        else:
            raise RuntimeError('Expected four disposable operation rows, saw %d' % len(jobs))

        starmap.ClearWaypoints()
        initial = [snapshot(jobs[key]) for key in FIXTURE_IDS]
        starmap.SetWaypoint(30000142, clearOtherWaypoints=True)
        blue.pyos.synchro.SleepWallclock(400)
        routed = [snapshot(jobs[key]) for key in FIXTURE_IDS[:2]]
        return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                    initial=initial, routed=routed)
    finally:
        starmap.ClearWaypoints()
        for waypoint in previous:
            starmap.SetWaypoint(waypoint, clearOtherWaypoints=False)
        if not was_enabled:
            provider._update_provider_state(False)


result = measure()
