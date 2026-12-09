"""Observe and cancel the native docked Crimewatch warning for the current pilot."""
import blue
import uthread2
from carbonui import const as uiconst
from eve.client.script.ui.station import undockQuestions
from eveuniverse.security import is_high_sec_or_higher, is_low_sec_or_higher


def labels(widget):
    text = getattr(widget, 'text', None)
    if isinstance(text, basestring) and text.strip():
        yield unicode(text)
    for child in list(getattr(widget, 'children', []) or []):
        for label in labels(child):
            yield label


def observe():
    dock = session.stationid or session.structureid
    if not dock or uicore.registry.GetModalWindow():
        raise RuntimeError('Start docked with no modal open')
    system_id = session.solarsystemid2
    security = sm.GetService('securitySvc').get_modified_security_class(system_id)
    crimewatch = sm.GetService('crimewatchSvc')
    criminal = crimewatch.IsCriminal(session.charid)
    engagements = crimewatch.GetMyEngagements()
    if criminal and is_high_sec_or_higher(security):
        expected = 'UndockCriminalConfirm'
    elif engagements and is_low_sec_or_higher(security):
        expected = 'UndockAggressionConfirm'
    else:
        raise RuntimeError('The current Crimewatch state does not require a warning')

    prompt = {}

    def answer():
        for attempt in xrange(80):
            modal = uicore.registry.GetModalWindow()
            if modal and getattr(modal, 'msgKey', None) == expected:
                try:
                    prompt.update(key=modal.msgKey, labels=list(labels(modal)),
                                  caption=next(labels(modal.topParent), None),
                                  body=unicode(modal._message_label.text),
                                  suppress=modal.FindChild('suppressContainer') is not None)
                finally:
                    modal.SetModalResult(uiconst.ID_NO)
                return
            blue.synchro.SleepWallclock(100)

    uthread2.start_tasklet(answer)
    permitted = undockQuestions.IsOkToUndockWithCrimewatchTimers()
    return dict(pilot=session.charid, dock=dock, system=system_id, security=security,
                criminal=bool(criminal), engagements=sorted(engagements), permitted=bool(permitted),
                retained=(session.stationid or session.structureid) == dock, prompt=prompt)


result = observe()
