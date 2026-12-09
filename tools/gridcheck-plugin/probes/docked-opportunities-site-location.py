"""Measure native site and operation header solar-system chips and their menus."""
import blue
import localization
from carbonui import const as uiconst
from carbonui.control.contextMenu.menuDataFactory import CreateMenuDataFromRawTuples
from carbonui.primitives.container import Container
from jobboard.client import get_job_board_service
from jobboard.client.features.dungeons.combat_anomalies.provider import CombatAnomaliesProvider
from jobboard.client.features.dungeons.ore_anomalies.provider import OreAnomaliesProvider
from jobboard.client.features.mercenary_tactical_operations.provider import MTOJobProvider


def read(job, host):
    page = job.construct_page(parent=host, show_related=False)
    try:
        chip = page._solar_system_chip
        chip._update_jumps()
        raw = chip.GetMenu()
        menu = raw if hasattr(raw, 'GetEntries') else CreateMenuDataFromRawTuples(raw)
        return dict(id=job.job_id, title=unicode(job.title), system=chip._solar_system_id,
                    name=unicode(chip._location_label.text), security=unicode(chip._security_status_label.text),
                    distance=unicode(chip._jump_label.text),
                    menu=[dict(path=entry.GetLabelPath(), text=unicode(entry.GetText()))
                          for entry in menu.GetEntries() if entry is not None])
    finally:
        page.Close()


def observe():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the staged native Arnon fixture')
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
        for provider, was_enabled in zip(providers, enabled):
            if not was_enabled:
                provider._update_provider_state(False)


result = observe()
