"""Measure native Active Opportunities text, tag and saved filters while docked."""
import blue
from jobboard.client import get_job_board_service
from jobboard.client.features.dungeons.combat_anomalies.provider import CombatAnomaliesProvider
from jobboard.client.ui.job_board_window import JobBoardWindow
from jobboard.client.ui.pages.active_page import ActivePage


def active_page():
    for _ in range(32):
        window = JobBoardWindow.GetIfOpen()
        if window:
            for page in window._content_container.children:
                if isinstance(page, ActivePage) and page._cards_container:
                    return page
        blue.pyos.synchro.SleepWallclock(250)
    raise RuntimeError('Missing Active Opportunities')


def wait_rows(page, count):
    for _ in range(32):
        if len(page._job_cards) == count:
            return
        blue.pyos.synchro.SleepWallclock(200)
    raise RuntimeError('Expected %s active rows, got %s' % (count, len(page._job_cards)))


def read(page):
    filters = page._filters_section
    chips = filters._filter_chips_container.children
    return dict(count=unicode(filters._label.text),
                searchWidth=filters._search_field.GetAbsolute()[2],
                filterLabel=unicode(filters._filters_button.label),
                rows=sorted(unicode(row.job.title) for row in page._job_cards.values()),
                chips=[dict(id=chip._value, label=unicode(chip._label.text), selected=bool(chip._selected_frame))
                       for chip in chips if hasattr(chip, '_value')])


def click_chip(page, value):
    filters = page._filters_section
    next(node for node in filters._filter_chips_container.children if getattr(node, '_value', None) == value).OnClick()


def search(page, value):
    filters = page._filters_section
    filters._search_field.SetValue(value)
    filters._search_submitted()


def observe():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the staged native Arnon fixture')
    service = get_job_board_service()
    key = 'opportunities_active_page_filter'
    expanded_key = 'opportunitiesFiltersExpanded'
    provider = service.get_provider(CombatAnomaliesProvider.PROVIDER_ID)
    enabled = provider._enabled
    tracked = dict(provider.get_tracked_job_ids())
    info = sm.GetService('infoPanel')
    expanded = info.GetExpandedMission()
    original = settings.char.ui.Get(key, {})
    original_expanded = settings.char.ui.Get(expanded_key, False)
    settings.char.ui.Set(key, {})
    settings.char.ui.Set(expanded_key, False)
    try:
        service.open_active_page()
        page = active_page()
        wait_rows(page, 2)
        initial = read(page)
        search(page, 'EIN SIGNAL')
        wait_rows(page, 1)
        keyword = read(page)
        search(page, '14750 unmatched')
        wait_rows(page, 0)
        empty = read(page)
        click_chip(page, '14750 unmatched')
        wait_rows(page, 1)
        click_chip(page, 'EIN SIGNAL')
        wait_rows(page, 2)
        page._filters_section._filters_button.OnClick()
        blue.pyos.synchro.SleepWallclock(350)
        available = read(page)
        click_chip(page, 'feature_epic_arcs')
        wait_rows(page, 2)
        blue.pyos.synchro.SleepWallclock(500)
        tag = read(page)
        search(page, 'BLUTBEFLECKTEN')
        wait_rows(page, 1)
        combined = read(page)
        JobBoardWindow.GetIfOpen().Close()
        service.open_active_page()
        page = active_page()
        wait_rows(page, 1)
        restored = read(page)
        click_chip(page, 'BLUTBEFLECKTEN')
        wait_rows(page, 2)
        click_chip(page, 'feature_epic_arcs')
        if not enabled:
            provider._update_provider_state(True)
        provider.refresh_jobs()
        for _ in range(24):
            site = next((job for job in provider.get_jobs().values() if job.instance_id == 1802), None)
            if site:
                break
            blue.pyos.synchro.SleepWallclock(250)
        if not site or site.solar_system_id != 30005002:
            raise RuntimeError('Expected native Laurvier combat site')
        provider.add_tracked_job(site)
        wait_rows(page, 3)
        search(page, 'LAURVIER')
        wait_rows(page, 1)
        location = read(page)
        return dict(pilot=session.charid, station=session.stationid, initial=initial, keyword=keyword, empty=empty,
                    available=available, tag=tag, combined=combined, restored=restored, location=location)
    finally:
        window = JobBoardWindow.GetIfOpen()
        if window:
            window.Close()
        settings.char.ui.Set(key, original)
        settings.char.ui.Set(expanded_key, original_expanded)
        provider._set_tracked_job_ids(tracked)
        if not enabled:
            provider._update_provider_state(False)
        if expanded:
            info.SetExpandedMission(expanded['featureID'], expanded['missionID'])
        else:
            info.SetExpandedMission('opportunities', -1)


result = observe()
