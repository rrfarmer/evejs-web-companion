"""Measure Agency attention separately from Journal escalation refreshes."""
from eve.client.script.ui.shared.agencyNew.contentProviders.contentProviderEscalations import ContentProviderEscalations
from utillib import KeyVal


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    provider = ContentProviderEscalations.__new__(ContentProviderEscalations)
    calls, invalidations, states = [], [], []
    real_get_service = sm.GetService
    neocom = KeyVal(Blink=lambda target, hint: calls.append(dict(target=target, hint=unicode(hint))))
    provider.InvalidateContentPieces = lambda: invalidations.append(True)
    live = len(real_get_service('journal').GetEscalations(1))
    try:
        sm.GetService = lambda name, *args, **kwargs: neocom if name == 'neocom' else real_get_service(name, *args, **kwargs)
        for step, instance in (('passive', None), ('zero', 0), ('notice', 7014991)):
            before = len(calls)
            if instance is None:
                provider.OnEscalationsDataUpdated()
            else:
                provider.OnEscalatingPathMessage(instance)
            states.append(dict(step=step, blinks=calls[before:]))
        return dict(station=session.stationid, liveRows=live, invalidations=len(invalidations), states=states)
    finally:
        sm.GetService = real_get_service


result = observe()
