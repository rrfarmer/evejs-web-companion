"""Measure the docked Proving Grounds window against an active server schedule."""

from carbon.common.script.util.format import FmtDate
from carbonui.uicore import uicore
import evetypes
from pvpFilaments.client.event_window.window import PVPFilamentEventWindow


def measure():
    if not session.charid or not session.stationid:
        raise RuntimeError('Start on a docked pilot')

    service = sm.GetService('pvpFilamentSvc')
    active = [row for row in service.GetActiveEvents() if not row['QA']]
    if not active:
        raise RuntimeError('The fixture server had no active Proving Grounds events')
    opening = PVPFilamentEventWindow.GetIfOpen()
    if not opening:
        uicore.cmd.OpenPVPFilamentEventWindow()
    window = PVPFilamentEventWindow.GetIfOpen()
    if not window:
        raise RuntimeError('The native Proving Grounds window did not open')

    try:
        controller = window._controller
        selected = controller._event_info
        assert controller.is_any_event_active and selected
        return dict(
            pilot=session.charid,
            station=session.stationid,
            active=sorted(row['scheduleID'] for row in active),
            matchTypeID=selected['matchTypeID'],
            scheduleID=selected['scheduleID'],
            filamentTypeID=controller.filament_type_id,
            filamentName=controller.filament_name,
            title=controller.event_title,
            description=controller.event_description,
            dates=[selected[key].isoformat() for key in ('startDate', 'endDate')],
            dateLabels=[FmtDate(value, 'ln') for value in (controller.event_start_date, controller.event_end_date)],
            rules=controller.rules_hint,
            restrictions=controller.ship_restrictions_hint,
            rewardsHint=controller.rewards_hint,
            rewards=[dict(typeID=row.typeID, amount=row.amount, name=evetypes.GetName(row.typeID))
                     for row in controller.event_rewards],
            dimensions=[window.width, window.height],
        )
    finally:
        if not opening:
            window.Close()


result = measure()
