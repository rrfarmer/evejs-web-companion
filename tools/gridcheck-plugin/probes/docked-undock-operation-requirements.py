"""Read native Inception undock inputs and cancel the prompt when requirements are missing."""
import blue
import evetypes
import uthread2
from carbonui import const as uiconst
from eve.client.script.ui.station import undockQuestions
from operations.client import util
from operations.client.eventdirector.operationscache import EventDirectorOperationCache
from operations.client.operationscontroller import GetOperationsController
from operations.common.const import OperationState
from operations.common.fsdloaders import OperationsLoader


def observe():
    dock = session.stationid or session.structureid
    if not dock or not session.shipid or uicore.registry.GetModalWindow():
        raise RuntimeError('Start docked with an active ship and no modal open')
    manager = sm.RemoteSvc('operationsManager')
    category = manager.get_active_category_id()
    progress = manager.get_character_progress() or {}
    eligible = bool(util.are_operations_active())
    active_states = (OperationState.ACTIVE, OperationState.REACTIVATED)
    active = sorted((category_id, operation_id, state)
                    for category_id, operations in progress.iteritems()
                    for operation_id, state, tasks in operations if state in active_states)
    catalog = OperationsLoader.GetData()
    cache = EventDirectorOperationCache()
    catalog_requirements = []
    for operation_id in sorted(catalog):
        requirements = cache._read_module_requirements_in_operation(catalog[operation_id])
        by_race = [(race, list(types)) for race, types in sorted(requirements.items()) if types]
        if by_race:
            catalog_requirements.append((operation_id, by_race))
    observation = dict(pilot=session.charid, dock=dock, ship=session.shipid,
                       race=session.raceID, eligible=eligible, activeCategory=category,
                       activeProgress=active, categories=len(progress),
                       operationCount=sum(len(operations) for operations in progress.itervalues()),
                       catalogCount=len(catalog), catalogRequirements=catalog_requirements,
                       checkEnabled=bool(util.CHECK_MODULE_REQUIREMENTS_ON_UNDOCK))
    controller = GetOperationsController() if eligible else None
    required = list(controller.get_active_operation_module_requirements()) if controller else []
    missing = util.get_missing_modules(required) if required else []
    observation.update(activeOperation=controller.get_active_operation_id() if controller else None,
                       required=required, missing=missing, missingNames=[evetypes.GetName(t) for t in missing])

    prompt = {}

    def answer():
        for attempt in xrange(80):
            modal = uicore.registry.GetModalWindow()
            if modal and getattr(modal, 'msgKey', None) == util.MISSING_REQUIREMENTS_DIALOG_ID:
                try:
                    prompt.update(key=modal.msgKey, body=unicode(modal._message_label.text),
                                  suppress=modal.FindChild('suppressContainer') is not None)
                finally:
                    modal.SetModalResult(uiconst.ID_NO)
                return
            blue.synchro.SleepWallclock(100)

    if missing and util.CHECK_MODULE_REQUIREMENTS_ON_UNDOCK:
        uthread2.start_tasklet(answer)
    observation.update(gateAllowed=bool(undockQuestions.IsOkToUndockInInceptionNPE()), prompt=prompt,
                       retained=(session.stationid or session.structureid) == dock)
    return observation


result = observe()
