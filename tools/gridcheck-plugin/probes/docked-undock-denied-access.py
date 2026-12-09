"""Read and cancel the native warning when the current structure denies docking."""
import blue
import structures
import uthread2
from carbonui import const as uiconst
from eve.client.script.ui.shared.dockedUI.controllers.structureController import StructureController
from eve.client.script.ui.station import undockQuestions


def labels(parent):
    text = getattr(parent, 'text', None)
    if isinstance(text, basestring) and text.strip():
        yield unicode(text)
    for child in list(getattr(parent, 'children', []) or []):
        for value in labels(child):
            yield value


def observe():
    dock = session.structureid
    if not dock or uicore.registry.GetModalWindow():
        raise RuntimeError('Dock in a structure with no modal open')
    if settings.user.suppress.Get('suppress.AskUndockInEnemySystem', None):
        raise RuntimeError('The warning is already suppressed in this client profile')
    access = sm.RemoteSvc('structureSettings').CharacterHasSetting(dock, structures.SETTING_HOUSING_CAN_DOCK)
    if access:
        raise RuntimeError('The current structure still permits this pilot to dock')
    owner = StructureController(itemID=dock).GetOwnerID()
    owner_name = cfg.eveowners.Get(owner).ownerName
    observation = {}

    def answer():
        for attempt in xrange(80):
            modal = uicore.registry.GetModalWindow()
            if modal and getattr(modal, 'msgKey', None) == 'AskUndockInEnemySystem':
                try:
                    observation.update(key=modal.msgKey, labels=list(labels(modal)),
                                       caption=next(labels(modal.topParent), None),
                                       body=unicode(modal._message_label.text))
                finally:
                    modal.SetModalResult(uiconst.ID_NO)
                return
            blue.synchro.SleepWallclock(100)

    uthread2.start_tasklet(answer)
    permitted = undockQuestions.IsOkToUndockInUnfriendlySpace()
    return dict(pilot=session.charid, structure=dock, owner=owner, ownerName=unicode(owner_name),
                access=bool(access), retained=session.structureid == dock, permitted=bool(permitted),
                prompt=observation)


result = observe()
