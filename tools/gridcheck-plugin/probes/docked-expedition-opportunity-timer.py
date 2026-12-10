"""Measure the Opportunities expedition timer near both urgency thresholds."""
import blue
import gametime
from carbonui.primitives.container import Container
from jobboard.client.ui import time_remaining
from utillib import KeyVal


def rgb(color):
    return [int(round(channel * 255)) for channel in tuple(color)[:3]]


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    live = sm.GetService('journal').GetEscalations()
    root = Container()
    samples = []
    try:
        for name, seconds in [('neutral', 24 * 3600 + 61), ('warning', 6 * 3600 + 61),
                              ('danger', 6 * 3600 - 61), ('expired', -1)]:
            expiry = gametime.GetWallclockTime() + seconds * 10000000L
            job = KeyVal(expiration_time=expiry, is_expired=seconds < 0)
            samples.append(dict(name=name, seconds=seconds,
                                icon=rgb(time_remaining._get_time_color_icon(expiry)),
                                label=rgb(time_remaining._get_time_color_text(expiry)),
                                markup=unicode(time_remaining._get_job_expiration_text(job))))
        job = KeyVal(expiration_time=gametime.GetWallclockTime() + 300000000L, is_expired=False)
        detail = time_remaining.TimeRemaining(parent=root, job=job)
        card = time_remaining.TimeRemainingIcon(parent=root, job=job)
        blue.pyos.synchro.SleepWallclock(40)
        detail_icon = detail._expiration_icon
        card_icon = card._expiration_icon
        return dict(station=session.stationid, live=len(live), samples=samples,
                    detail=dict(width=detail_icon.width, height=detail_icon.height, art=detail_icon.texturePath,
                                text=unicode(detail._expiration_label.text)),
                    card=dict(width=card_icon.width, height=card_icon.height, art=card_icon.texturePath))
    finally:
        root.Close()


result = observe()
