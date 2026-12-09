"""Measure site and Mercenary Tactical Operation tag chips and their navigation."""
import blue
import localization
from carbonui.control.chip import ContentTagChip
from jobboard.client import get_job_board_service, get_primary_feature_tags
from jobboard.client.features.dungeons.combat_anomalies.provider import CombatAnomaliesProvider
from jobboard.client.features.dungeons.ore_anomalies.provider import OreAnomaliesProvider
from jobboard.client.features.mercenary_tactical_operations.provider import MTOJobProvider
from jobboard.client.ui.job_board_window import JobBoardWindow, JobDetailsWindow
from jobboard.client.ui.pages.details_page import JobPage


def descend(root):
    for child in getattr(root, 'children', ()):
        yield child
        for descendant in descend(child):
            yield descendant


def show(service, job, instanced):
    service.open_job(job.job_id, instanced=instanced)
    for _ in range(24):
        if instanced:
            root = next((w for w in uicore.registry.GetWindowsByClass(JobDetailsWindow) if w.job_id == job.job_id), None)
        else:
            root = JobBoardWindow.GetIfOpen()
        page = next((node for node in descend(root) if isinstance(node, JobPage) and node.job.job_id == job.job_id), None)
        chips = [node for node in descend(page) if isinstance(node, ContentTagChip)] if page else []
        if chips:
            return root, chips
        blue.pyos.synchro.SleepWallclock(150)
    raise RuntimeError('No content tag chips for %s' % job.job_id)


def describe(service, job, targets, instanced):
    host, chips = show(service, job, instanced)
    primary = get_primary_feature_tags()
    rows = [dict(id=chip._value, title=unicode(chip._content_tag.title), height=chip.height,
                 icon=bool(chip._value in primary and chip._content_tag.icon)) for chip in chips]
    results = []
    for target in targets:
        host, chips = show(service, job, instanced)
        next(chip for chip in chips if chip._value == target).OnClick()
        blue.pyos.synchro.SleepWallclock(500)
        board = JobBoardWindow.GetIfOpen()
        controller = board._controller.page_controller
        tags = controller.get_as_dict().get('content_tag_ids', [])
        browser_jobs = service.get_available_jobs(filters=controller.get_as_dict())
        results.append(dict(id=target, page=board._controller.page_id, tags=list(tags),
                            primary=controller.primary_content_tag_id,
                            jobs=sorted((dict(id=row.job_id, title=unicode(row.title), provider=row.provider_id)
                                         for row in browser_jobs if row.provider_id in
                                         ('combat_anomalies', 'ore_anomalies', 'mercenary_tactical_ops')),
                                        key=lambda row: row['id']),
                            detachedSurvives=bool(instanced and not host.destroyed)))
    if instanced:
        host.Close()
    return dict(title=unicode(job.title), id=job.job_id, career=unicode(job.career_title), chips=rows, opened=results)


def observe():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the staged native Arnon fixture')
    service = get_job_board_service()
    providers = [service.get_provider(cls.PROVIDER_ID) for cls in
                 (CombatAnomaliesProvider, OreAnomaliesProvider, MTOJobProvider)]
    enabled = [provider._enabled for provider in providers]
    try:
        for provider in providers:
            if not provider._enabled:
                provider._update_provider_state(True)
            provider.refresh_jobs()
        groups = []
        for _ in range(24):
            groups = [list(provider.get_jobs().values()) for provider in providers]
            if all(groups):
                break
            blue.pyos.synchro.SleepWallclock(250)
        combat, ore = [min(rows, key=lambda job: job.instance_id) for rows in groups[:2]]
        operation = next(job for job in groups[2] if job.dungeon_id == 12355)
        return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                    combat=describe(service, combat, ('feature_combat_anomalies', 'feature_dungeons'), False),
                    ore=describe(service, ore, ('feature_ore_anomalies',), True),
                    operation=describe(service, operation, ('feature_mercenary_tactical_ops', 'activity_combat'), True))
    finally:
        for window in uicore.registry.GetWindowsByClass(JobDetailsWindow):
            window.Close()
        if JobBoardWindow.GetIfOpen():
            JobBoardWindow.GetIfOpen().Close()
        for provider, was_enabled in zip(providers, enabled):
            if not was_enabled:
                provider._update_provider_state(False)


result = observe()
