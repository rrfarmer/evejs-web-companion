"""Measure native Mercenary Tactical Operation menus on docked cards, details and tracked entries."""
import blue
import localization
from carbonui import const as uiconst
from carbonui.primitives.container import Container
from jobboard.client import get_job_board_service, job_board_service
from jobboard.client.features.mercenary_tactical_operations.provider import MTOJobProvider
from jobboard.client.ui.job_board_window import JobBoardWindow, JobDetailsWindow


class ShiftKey(object):
    def __init__(self, core):
        self.core = core
        self.uilib = self

    def Key(self, key):
        return key == uiconst.VK_SHIFT or self.core.uilib.Key(key)

    def __getattr__(self, name):
        return getattr(self.core, name)


def entries(menu):
    return [] if menu is None else [entry for entry in menu.GetEntries() if entry is not None]


def snapshot(menu):
    return [dict(label=unicode(row.GetText()), path=row.GetLabelPath(),
                 sub=[dict(label=unicode(item.GetText()), path=item.GetLabelPath())
                      for item in entries(row.GetSubMenuData())])
            for row in entries(menu)]


def action(menu, label):
    next(row for row in entries(menu) if row.GetText() == localization.GetByLabel(label)).ExecuteFunction()


def read(service, host, job):
    provider = job.provider
    if job.is_tracked:
        provider.remove_tracked_job(job)
    card = job.construct_card(parent=host)
    page = job.construct_page(parent=host, show_related=False)
    core = uicore
    try:
        card_menu = card.GetMenu()
        before = snapshot(card_menu)
        details = snapshot(page._header_container.GetMenu())
        action(card_menu, 'UI/Opportunities/ViewOpportunity')
        blue.pyos.synchro.SleepWallclock(500)
        board = JobBoardWindow.GetIfOpen()
        inline = board.get_open_job_id()
        board.Close()
        job_board_service.uicore = ShiftKey(core)
        action(page._header_container.GetMenu(), 'UI/Opportunities/ViewOpportunity')
        blue.pyos.synchro.SleepWallclock(500)
        separate = next(window for window in core.registry.GetWindowsByClass(JobDetailsWindow) if window.job_id == job.job_id)
        separate_id = separate.job_id
        separate.Close()
        job_board_service.uicore = core
        action(card.GetMenu(), 'UI/Common/Track')
        info_entry = job.INFO_PANEL_ENTRY_CLASS(job=job, parent=host, on_click=lambda *args: None)
        tracked_menu = info_entry.GetMenu()
        tracked = snapshot(tracked_menu)
        active = any(entry.job_id == job.job_id for entry in service.get_active_jobs())
        action(tracked_menu, 'UI/Common/Untrack')
        info_entry.Close()
        return dict(id=job.job_id, title=unicode(job.title), started=unicode(job.subtitle), system=job.solar_system_id, card=before,
                    details=details, tracked=tracked, inline=inline, separate=separate_id, active=active,
                    cleared=not job.is_tracked, boardClosed=JobBoardWindow.GetIfOpen() is None)
    finally:
        job_board_service.uicore = core
        page.Close()
        card.Close()


def observe():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the staged native Arnon fixture')
    service = get_job_board_service()
    info = sm.GetService('infoPanel')
    providers = [service.get_provider(MTOJobProvider.PROVIDER_ID)]
    enabled = [provider._enabled for provider in providers]
    previous = [dict(provider.get_tracked_job_ids()) for provider in providers]
    previous_expanded = info.GetExpandedMission()
    host = Container(parent=uicore.layer.main, state=uiconst.UI_HIDDEN)
    try:
        for provider in providers:
            if not provider._enabled:
                provider._update_provider_state(True)
            provider.refresh_jobs()
        expected = (12355, 12356)
        for _ in range(28):
            operations = {job.dungeon_id: job for job in providers[0].get_jobs().values()
                          if job.is_available_in_browse and job.dungeon_id in expected}
            if len(operations) == len(expected):
                break
            blue.pyos.synchro.SleepWallclock(250)
        if len(operations) != len(expected):
            raise RuntimeError('Expected both native operation fixtures, got %r' % operations.keys())
        return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                    operations={str(id): read(service, host, operations[id]) for id in expected})
    finally:
        host.Close()
        if JobBoardWindow.GetIfOpen():
            JobBoardWindow.GetIfOpen().Close()
        for window in uicore.registry.GetWindowsByClass(JobDetailsWindow):
            window.Close()
        for provider, ids, was_enabled in zip(providers, previous, enabled):
            provider._set_tracked_job_ids(ids)
            if not was_enabled:
                provider._update_provider_state(False)
        if previous_expanded:
            info.SetExpandedMission(previous_expanded['featureID'], previous_expanded['missionID'])
        else:
            info.SetExpandedMission('opportunities', -1)


result = observe()
