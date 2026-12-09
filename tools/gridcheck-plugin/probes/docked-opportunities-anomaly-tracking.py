"""Measure native anomaly tracking controls, Active membership and info-panel selection."""
import blue
import localization
from carbonui import const as uiconst
from carbonui.primitives.container import Container
from jobboard.client import get_job_board_service
from jobboard.client.features.dungeons.combat_anomalies.provider import CombatAnomaliesProvider
from jobboard.client.features.dungeons.ice_belts.provider import IceBeltsProvider
from jobboard.client.features.dungeons.ore_anomalies.provider import OreAnomaliesProvider
from jobboard.client.ui.track_button import TrackJobButton, TrackJobIconButton


def descend(parent):
    for child in getattr(parent, 'children', ()):
        yield child
        for descendant in descend(child):
            yield descendant


def controls(job, host):
    page = job.construct_page(parent=host, show_related=False)
    card = job.construct_card(parent=host)
    for _ in range(12):
        button = next((node for node in descend(page) if isinstance(node, TrackJobButton)), None)
        icon = next((node for node in descend(card) if isinstance(node, TrackJobIconButton)), None)
        if button and icon:
            return page, button, icon
        blue.pyos.synchro.SleepWallclock(150)
    raise RuntimeError('Missing tracking controls for %s' % job.job_id)


def read(job, page, button, icon):
    cta = page._cta_buttons_container
    labels = []
    for child in descend(cta):
        label = getattr(child, 'label', None)
        if isinstance(label, basestring) and label and label not in labels:
            labels.append(unicode(label))
    return dict(id=job.job_id, name=unicode(job.title), system=job.solar_system_id,
                icon=unicode(icon.hint), button=unicode(button.label), tracked=job.is_tracked,
                active=job.is_available_in_active, cta=labels)


def snapshot(service, info, ids):
    active = [job.job_id for job in service.get_active_jobs() if job.job_id in ids]
    tracked = [job.job_id for job in service.get_tracked_jobs() if job.job_id in ids]
    expanded = info.GetExpandedMission()
    return dict(active=sorted(active), tracked=sorted(tracked), expanded=expanded['missionID'] if expanded else None)


def observe():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the staged native Arnon fixture')
    service = get_job_board_service()
    info = sm.GetService('infoPanel')
    providers = [service.get_provider(cls.PROVIDER_ID) for cls in
                 (CombatAnomaliesProvider, OreAnomaliesProvider, IceBeltsProvider)]
    enabled = [provider._enabled for provider in providers]
    previous = [dict(provider.get_tracked_job_ids()) for provider in providers]
    previous_expanded = info.GetExpandedMission()
    host = Container(parent=uicore.layer.main, state=uiconst.UI_HIDDEN)
    try:
        for provider in providers:
            if not provider._enabled:
                provider._update_provider_state(True)
            provider.refresh_jobs()
        for _ in range(24):
            groups = [[job for job in provider.get_jobs().values() if job.is_available_in_browse] for provider in providers]
            if all(groups[:2]):
                break
            blue.pyos.synchro.SleepWallclock(250)
        combat, ore = [min(rows, key=lambda row: row.instance_id) for rows in groups[:2]]
        ids = (combat.job_id, ore.job_id)
        for provider, job in zip(providers, (combat, ore)):
            if job.is_tracked:
                provider.remove_tracked_job(job)
        combat_page, combat_button, combat_icon = controls(combat, host)
        ore_page, ore_button, ore_icon = controls(ore, host)
        before = dict(combat=read(combat, combat_page, combat_button, combat_icon),
                      ore=read(ore, ore_page, ore_button, ore_icon))
        combat_button._on_click()
        one = snapshot(service, info, ids)
        ore_icon._on_click()
        both = snapshot(service, info, ids)
        after = dict(combat=read(combat, combat_page, combat_button, combat_icon),
                     ore=read(ore, ore_page, ore_button, ore_icon))
        ore_button._on_click()
        last = snapshot(service, info, ids)
        combat_icon._on_click()
        cleared = snapshot(service, info, ids)
        return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                    before=before, after=after, one=one, both=both, last=last, cleared=cleared,
                    iceCount=len(groups[2]))
    finally:
        host.Close()
        for provider, previous_ids, was_enabled in zip(providers, previous, enabled):
            provider._set_tracked_job_ids(previous_ids)
            if not was_enabled:
                provider._update_provider_state(False)
        if previous_expanded:
            info.SetExpandedMission(previous_expanded['featureID'], previous_expanded['missionID'])
        else:
            info.SetExpandedMission('opportunities', -1)


result = observe()
