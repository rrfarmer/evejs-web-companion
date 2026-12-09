"""Read and cancel the native wartime undock warning while docked."""
import blue
import uthread2
from carbonui import const as uiconst
from eve.client.script.ui.station import undockQuestions


def labels(parent):
    text = getattr(parent, 'text', None)
    if isinstance(text, basestring) and text.strip():
        yield unicode(text)
    for child in list(getattr(parent, 'children', []) or []):
        for value in labels(child):
            yield value


def observe():
    dock = session.stationid
    system = session.solarsystemid2
    if not dock or uicore.registry.GetModalWindow():
        raise RuntimeError('Dock at an NPC station with no other modal open')
    active = sm.GetService('war').IsPlayerCurrentlyAtWarOrInFW()
    high = sm.GetService('securitySvc').is_effective_high_sec_system(system)
    if not active or not high or session.warfactionid:
        raise RuntimeError('This observation requires a corporation war in high security and no militia')
    observation = {}

    def answer():
        for attempt in xrange(80):
            modal = uicore.registry.GetModalWindow()
            if modal and getattr(modal, 'msgKey', None) == 'AskUndockInHighSecWhileAtWar':
                try:
                    observation.update(key=modal.msgKey, labels=list(labels(modal)),
                                       caption=next(labels(modal.topParent), None),
                                       body=unicode(modal._message_label.text))
                finally:
                    modal.SetModalResult(uiconst.ID_NO)
                return
            blue.synchro.SleepWallclock(100)

    uthread2.start_tasklet(answer)
    permitted = undockQuestions.IsOkToUndockInHighSecWhileAtWar()
    return dict(pilot=session.charid, corporation=session.corpid, alliance=session.allianceid,
                militia=session.warfactionid, active=bool(active), high=bool(high), system=system,
                station=dock, retained=session.stationid == dock, permitted=bool(permitted),
                prompt=observation)


result = observe()
