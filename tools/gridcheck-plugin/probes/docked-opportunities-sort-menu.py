"""Read and activate the native Opportunities sort radios on build 3724492."""
import blue
from carbonui.control.contextMenu.contextMenu import CreateMenuView
from carbonui.control.contextMenu.menuEntryData import MenuEntryDataRadioButton
from jobboard.client import get_job_board_service
from jobboard.client.features.mercenary_tactical_operations.provider import MTOJobProvider
from jobboard.client.job_board_settings import list_view_setting, sort_by_setting
from jobboard.client.ui.job_board_window import JobBoardWindow
from jobboard.client.ui.pages.filtered_page import FilteredPage


def current_page(expected):
    for _ in range(32):
        window = JobBoardWindow.GetIfOpen()
        if window:
            for page in window._content_container.children:
                if isinstance(page, FilteredPage) and type(page).__name__ == expected and page._job_cards:
                    return page
        blue.pyos.synchro.SleepWallclock(250)
    raise RuntimeError('Missing populated %s, got %r' % (expected, [(type(node).__name__, len(getattr(node, '_job_cards', {}))) for node in window._content_container.children] if window else []))


def titles(page):
    blue.pyos.synchro.SleepWallclock(450)
    rows = sorted(page._job_cards.values(), key=lambda row: (row.absoluteTop, row.absoluteLeft))
    return [unicode(row.job.title) for row in rows]


def measure(page, choose=None):
    button = page._filters_section._sort_button
    data = button.GetMenu()
    entries = data.GetEntries()
    menu = CreateMenuView(data)
    try:
        blue.pyos.synchro.SleepWallclock(150)
        radios = [dict(value=row.value, label=unicode(row.GetText()), checked=row.setting.get() == row.value)
                  for row in entries if isinstance(row, MenuEntryDataRadioButton)]
        chosen = None
        if choose:
            view = next(view for view in menu.entries
                        if getattr(getattr(view, 'menuEntryData', None), 'value', None) == choose)
            view.OnClick()
            chosen = sort_by_setting.get()
        return dict(label=unicode(button.label), radio=radios, chosen=chosen,
                    dividers=sum(row is None for row in entries),
                    caption=entries[0].GetText(), buttonSize=list(button.GetAbsolute()[2:]))
    finally:
        menu.Close()


def observe():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the staged native Arnon fixture')
    service = get_job_board_service()
    provider = service.get_provider(MTOJobProvider.PROVIDER_ID)
    enabled = provider._enabled
    settings_key = 'opportunities_browse_page_filter'
    filters = settings.char.ui.Get(settings_key, {})
    previous_view, previous_sort = list_view_setting.get(), sort_by_setting.get()
    try:
        if not enabled:
            provider._update_provider_state(True)
        provider.refresh_jobs()
        for _ in range(28):
            operations = [job for job in provider.get_jobs().values() if job.is_available_in_browse]
            if len(operations) == 2:
                break
            blue.pyos.synchro.SleepWallclock(250)
        if len(operations) != 2:
            raise RuntimeError('Expected two operation fixtures, got %d' % len(operations))
        list_view_setting.set(True)
        sort_by_setting.set('relevance')
        service.open_browse_page(keyword=u'S\u00f6ldner')
        browse = current_page('BrowsePage')
        initial = measure(browse, 'name')
        ascending = titles(browse)
        second = measure(browse, 'name_reversed')
        descending = titles(browse)
        service.open_active_page()
        active = current_page('ActivePage')
        active_descending = titles(active)
        shared = measure(active, 'name')
        active_ascending = titles(active)
        return dict(pilot=session.charid, station=session.stationid, initial=initial, second=second,
                    shared=shared, ascending=ascending, descending=descending,
                    activeAscending=active_ascending, activeDescending=active_descending)
    finally:
        window = JobBoardWindow.GetIfOpen()
        if window:
            window.Close()
        list_view_setting.set(previous_view)
        sort_by_setting.set(previous_sort)
        settings.char.ui.Set(settings_key, filters)
        if not enabled:
            provider._update_provider_state(False)


result = observe()
