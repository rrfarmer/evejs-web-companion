"""Measure the docked wardrobe exit confirmation and discarded appearance."""
import blue
from carbonui import uiconst
import paperdoll
import traceback
import uthread
from carbonui.uicore import uicore


def wait_for(predicate, message):
    for attempt in xrange(260):
        value = predicate()
        if value:
            return value
        blue.synchro.SleepWallclock(200)
    raise RuntimeError(message)


if session.stationid != 60012607 or session.charid != 140000003:
    raise RuntimeError('Expected the disposable Arnon observer')
pilot = session.charid
character = sm.GetService('character')
gender = 'female' if session.genderID == 0 else 'male'
view = sm.GetService('viewState')
wait_for(lambda: view.GetActiveViewName() == 'hangar' and view.isOpeningView is None, 'Hangar transition did not settle')
opening_errors = []


def open_customization():
    try:
        view.ActivateView('charactercreation', charID=pilot, gender=session.genderID, raceID=session.raceID,
                          bloodlineID=session.bloodlineID, dollState=paperdoll.State.no_recustomization)
    except Exception:
        opening_errors.append(traceback.format_exc())


def ready_slider():
    if opening_errors:
        raise ValueError(opening_errors[0])
    layer = getattr(uicore.layer, 'charactercreation', None)
    controller = getattr(layer, 'controller', None)
    step = getattr(controller, 'step', None)
    slider = getattr(step, 'historySlider', None)
    if slider and step.IsDollReady():
        manager = getattr(controller, 'dollManager', None) or controller
        if manager.GetDollDNAHistory():
            return manager, slider


def open_wardrobe():
    wait_for(lambda: view.GetActiveViewName() == 'hangar' and view.isOpeningView is None, 'Hangar transition did not settle')
    uthread.new(open_customization)
    return wait_for(ready_slider, 'Native docked wardrobe did not load')[0]


def answer_close(answer):
    controller = uicore.layer.charactercreation.controller
    if uicore.registry.GetModalWindow():
        raise RuntimeError('Another native modal is active')
    uthread.new(controller.CancelCharacterCreation)
    modal = wait_for(uicore.registry.GetModalWindow, 'No wardrobe close confirmation')
    key = modal.msgKey
    modal.SetModalResult(answer)
    wait_for(lambda: not uicore.registry.GetModalWindow(), 'Close confirmation did not dismiss')
    return key


def shirt():
    return character.characterMetadata[pilot].types.get('topmiddle')


manager = open_wardrobe()
initial = shirt()
clean_prompt = answer_close(uiconst.ID_NO)
clean_retained = view.IsViewActive('charactercreation')
resource, type_data, type_id = next(row for row in character.GetAvailableTypesByCategory('topmiddle', gender, session.raceID)
                                   if row[2] is None and row[0] != initial)
manager.SetItemType((resource, type_data, None))
wait_for(lambda: shirt() == resource and not character.GetSingleCharacter(pilot).doll.IsBusyUpdating(), 'Draft shirt did not load')
dirty_prompt = answer_close(uiconst.ID_NO)
retained = shirt()
discard_prompt = answer_close(uiconst.ID_YES)
wait_for(lambda: view.GetActiveViewName() == 'hangar' and view.isOpeningView is None, 'Confirm did not leave wardrobe')
open_wardrobe()
reopened = shirt()
answer_close(uiconst.ID_YES)
wait_for(lambda: view.GetActiveViewName() == 'hangar', 'Did not return to hangar')

result = dict(station=session.stationid, pilot=pilot, initial=initial, edited=resource, retained=retained,
              reopened=reopened, cleanRetained=clean_retained, prompts=[clean_prompt, dirty_prompt, discard_prompt])
