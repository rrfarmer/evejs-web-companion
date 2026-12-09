"""Measure native site and operation links, card drags and Shift navigation."""
import blue
import localization
from carbonui import const as uiconst
from carbonui.primitives.container import Container
from jobboard.client import get_job_board_service, job_board_service, link as job_link
from jobboard.client.features.dungeons.combat_anomalies.provider import CombatAnomaliesProvider
from jobboard.client.features.dungeons.ore_anomalies.provider import OreAnomaliesProvider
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


def read(job, host):
    page = job.construct_page(parent=host, show_related=False)
    card = job.construct_card(parent=host)
    core = uicore
    try:
        button = next(child for child in page._top_buttons_container.children if child.name == 'link_button')
        page_data = button.GetDragData()
        card_data = card.GetDragData()
        link = page_data[0].get_link()
        card_link = card_data[0].get_link()
        job_link._handle_link(link.url)
        blue.pyos.synchro.SleepWallclock(600)
        board = JobBoardWindow.GetIfOpen()
        destination = board.get_open_job_id()
        board.Close()
        job_board_service.uicore = ShiftKey(core)
        job_link._handle_link(link.url)
        blue.pyos.synchro.SleepWallclock(600)
        separate = next(window for window in core.registry.GetWindowsByClass(JobDetailsWindow) if window.job_id == job.job_id)
        boardClosed = JobBoardWindow.GetIfOpen() is None
        separate.Close()
        return dict(id=job.job_id, name=unicode(job.title), url=unicode(link.url), text=unicode(link.text),
                    markup=unicode(link), count=len(page_data), cardCount=len(card_data),
                    matches=(link.url == card_link.url and link.text == card_link.text),
                    dragHint=unicode(button.hint), followHint=unicode(job_link._get_link_hint(link.url)),
                    destination=destination, separate=separate.job_id, boardClosed=boardClosed)
    finally:
        job_board_service.uicore = core
        page.Close()
        card.Close()


def observe():
    if session.charid != 140000006 or session.stationid != 60012607 or session.fleetid:
        raise RuntimeError('Start on the staged native Arnon fixture outside a fleet')
    service = get_job_board_service()
    providers = [service.get_provider(cls.PROVIDER_ID) for cls in
                 (CombatAnomaliesProvider, OreAnomaliesProvider, MTOJobProvider)]
    enabled = [provider._enabled for provider in providers]
    host = Container(parent=uicore.layer.main, state=uiconst.UI_HIDDEN)
    try:
        for provider in providers:
            if not provider._enabled:
                provider._update_provider_state(True)
            provider.refresh_jobs()
        for _ in range(24):
            groups = [list(provider.get_jobs().values()) for provider in providers]
            if all(groups):
                break
            blue.pyos.synchro.SleepWallclock(250)
        combat, ore = [min(rows, key=lambda job: job.instance_id) for rows in groups[:2]]
        operation = next(job for job in groups[2] if job.dungeon_id == 12355)
        return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                    combat=read(combat, host), ore=read(ore, host), operation=read(operation, host))
    finally:
        host.Close()
        board = JobBoardWindow.GetIfOpen()
        if board:
            board.Close()
        for window in uicore.registry.GetWindowsByClass(JobDetailsWindow):
            window.Close()
        for provider, was_enabled in zip(providers, enabled):
            if not was_enabled:
                provider._update_provider_state(False)


result = observe()
