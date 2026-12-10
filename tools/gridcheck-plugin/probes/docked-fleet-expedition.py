"""Measure the docked fleet expedition message, action buttons and suppression."""
import blue
from eve.client.script.parklife.transmissionMgr import Telecom, suppress_transmission_setting

if session.stationid != 60012607 or session.charid != 140000003:
    raise RuntimeError('Expected the disposable Arnon observer')


def send(sender):
    sm.GetService('journal').OnFleetEscalatingPathMessage(sender, 713713)
    blue.synchro.SleepWallclock(500)
    return Telecom.GetIfOpen()


Telecom.CloseIfOpen()
original = suppress_transmission_setting.get()
try:
    suppress_transmission_setting.set(False)
    self_notice = bool(send(session.charid))
    window = send(140000001)
    if not window:
        raise RuntimeError('Fleet transmission did not open')
    caption = window.GetCaption()
    title = window.sr.header.text
    text = window.label.text
    has_checkbox = bool(window.suppressCheckbox)
    instance = window.sr.instanceID
    system = window.sr.solarSystemID
    window.suppressCheckbox.SetValue(True)
    window.CloseFromButton()
    suppressed = not bool(send(140000001))
finally:
    Telecom.CloseIfOpen()
    suppress_transmission_setting.set(original)

result = dict(station=session.stationid, pilot=session.charid, sender=140000001, caption=caption,
              title=title, text=text, selfNotice=self_notice, checkbox=has_checkbox, instance=instance,
              system=system, suppressed=suppressed)
