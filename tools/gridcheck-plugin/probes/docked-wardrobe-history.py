"""Measure branching appearance history in the native docked wardrobe."""
import blue
import localization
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


uthread.new(open_customization)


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


try:
    manager, slider = wait_for(ready_slider, 'Native docked Undo History did not load')
except RuntimeError:
    layer = getattr(uicore.layer, 'charactercreation', None)
    controller = getattr(layer, 'controller', None)
    step = getattr(controller, 'step', None)
    raise RuntimeError('Native Undo History did not load in %r: controller=%r, step=%r' %
                       (sm.GetService('viewState').GetActiveViewName(), type(controller), type(step)))


def state():
    index, maximum = slider.GetCurrentIndexAndMaxIndex()
    return dict(index=index, maximum=maximum, entries=len(manager.GetDollDNAHistory()),
                shirt=character.characterMetadata[pilot].types.get('topmiddle'))


def current(resource):
    return character.characterMetadata[pilot].types.get('topmiddle') == resource and not character.GetSingleCharacter(pilot).doll.IsBusyUpdating()


def apply(resource, type_data):
    manager.SetItemType((resource, type_data, None))
    wait_for(lambda: current(resource), 'Native shirt edit did not settle')
    blue.synchro.SleepWallclock(500)
    return state()


def step_to(direction, resource):
    slider.ButtonScroll(direction)
    wait_for(lambda: current(resource), 'Native history did not restore the expected shirt')
    blue.synchro.SleepWallclock(400)
    return state()


initial = state()
choices = [(resource, type_data) for resource, type_data, type_id in character.GetAvailableTypesByCategory('topmiddle', gender, session.raceID)
           if type_id is None and resource != initial['shirt']]
if len(choices) < 3:
    raise RuntimeError('Three different stock shirts are required')
first = apply(*choices[0])
second = apply(*choices[1])
previous = step_to(-1, choices[0][0])
following = step_to(1, choices[1][0])
step_to(-1, choices[0][0])
branch = apply(*choices[2])
slider.ButtonScroll(1)
blue.synchro.SleepWallclock(400)
terminal = state()

result = dict(station=session.stationid, pilot=pilot, gender=gender, initial=initial, first=first, second=second,
              previous=previous, following=following, branch=branch, terminal=terminal,
              label=localization.GetByLabel('UI/Login/CharacterCreation/UndoHistory'))
