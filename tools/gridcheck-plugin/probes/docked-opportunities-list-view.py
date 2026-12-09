"""Measure native Opportunities Grid/List switching on the docked client."""
import blue
from jobboard.client import get_job_board_service
from jobboard.client.job_board_settings import list_view_setting
from jobboard.client.features.dungeons.combat_anomalies.provider import CombatAnomaliesProvider
from jobboard.client.features.mercenary_tactical_operations.provider import MTOJobProvider
from jobboard.client.ui.job_board_window import JobBoardWindow
from jobboard.client.ui.pages.filtered_page import FilteredPage


def current_page(expected):
    for _ in range(32):
        window = JobBoardWindow.GetIfOpen()
        if window:
            for page in window._content_container.children:
                if isinstance(page, FilteredPage) and type(page).__name__ == expected and page._cards_container and page._job_cards:
                    return page
        blue.pyos.synchro.SleepWallclock(250)
    raise RuntimeError('Missing populated %s, got %r' % (expected, [type(node).__name__ for node in window._content_container.children] if window else []))


def path(button):
    value = button.texturePath
    return unicode(value.resolve(button.icon.width) if hasattr(value, 'resolve') else value)


def read(page):
    button = page._filters_section._view_button
    rows = sorted(page._job_cards.values(), key=lambda row: row.GetAbsolute()[1:2] + row.GetAbsolute()[0:1])
    examples = {}
    for row in rows:
        job = row.job
        kind = job.job_id.split(':', 1)[0]
        if kind not in examples:
            x, y, w, h = row.GetAbsolute()
            examples[kind] = dict(id=job.job_id, title=unicode(job.title), row=type(row).__name__,
                                  width=w, height=h, padTop=row.padTop, padBottom=row.padBottom,
                                  hasLocation=bool(getattr(row, '_solar_system_chip', None)))
    return dict(list=page.display_as_list, icon=path(button),
                buttonSize=list(button.GetAbsolute()[2:]), iconSize=[button.icon.width, button.icon.height],
                count=len(rows), ids=sorted(row.job.job_id for row in rows),
                titles=sorted(unicode(row.job.title) for row in rows), examples=examples)


def toggle(page):
    page._filters_section._view_button.OnClick()
    blue.pyos.synchro.SleepWallclock(1200)


def observe():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the staged native Arnon fixture')
    service = get_job_board_service()
    previous = list_view_setting.get()
    providers = [service.get_provider(cls.PROVIDER_ID) for cls in (CombatAnomaliesProvider, MTOJobProvider)]
    enabled = [provider._enabled for provider in providers]
    tracked = dict(providers[0].get_tracked_job_ids())
    key = 'opportunities_browse_page_filter'
    previous_filter = settings.char.ui.Get(key, {})
    info = sm.GetService('infoPanel')
    expanded = info.GetExpandedMission()
    try:
        escalations = len(sm.GetService('journal').GetEscalations(force=1))
        for provider in providers:
            if not provider._enabled:
                provider._update_provider_state(True)
            provider.refresh_jobs()
        for _ in range(24):
            sites = [job for job in providers[0].get_jobs().values() if job.is_available_in_browse]
            if sites:
                break
            blue.pyos.synchro.SleepWallclock(250)
        providers[0].add_tracked_job(min(sites, key=lambda job: job.instance_id))
        list_view_setting.set(False)
        service.open_browse_page(keyword=u'S\u00f6ldner')
        browse = current_page('BrowsePage')
        grid = read(browse)
        toggle(browse)
        listing = read(browse)
        service.open_active_page()
        active = current_page('ActivePage')
        active_list = read(active)
        toggle(active)
        active_grid = read(active)
        service.open_browse_page(keyword=u'S\u00f6ldner')
        reset = read(current_page('BrowsePage'))
        return dict(pilot=session.charid, station=session.stationid, escalations=escalations,
                    grid=grid, listing=listing, activeList=active_list, activeGrid=active_grid, reset=reset)
    finally:
        list_view_setting.set(previous)
        window = JobBoardWindow.GetIfOpen()
        if window:
            window.Close()
        settings.char.ui.Set(key, previous_filter)
        providers[0]._set_tracked_job_ids(tracked)
        for provider, was_enabled in zip(providers, enabled):
            if not was_enabled:
                provider._update_provider_state(False)
        if expanded:
            info.SetExpandedMission(expanded['featureID'], expanded['missionID'])
        else:
            info.SetExpandedMission('opportunities', -1)


result = observe()
