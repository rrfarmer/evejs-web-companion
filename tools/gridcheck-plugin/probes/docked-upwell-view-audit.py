"""Recheck docked hangar and exterior controls while preserving the disposable pilot's location."""
import re
import blue
from localization import GetByLabel
from eve.client.script.ui.shared.dockedUI.controllers.stationController import StationController
from eve.client.script.ui.shared.dockedUI.controllers.structureController import StructureController


def wait_for(predicate):
    for _ in xrange(180):
        if predicate():
            return
        blue.synchro.SleepWallclock(200)
    raise RuntimeError('Docked view did not settle')


def observe():
    station = session.stationid
    if not station or session.structureid:
        raise RuntimeError('Expected the isolated pilot to be in an NPC station')
    slash = sm.RemoteSvc('slash')
    view = sm.GetService('viewState')
    npc = StationController(station).HasDockModes()
    seeded = re.search(r'(?<!\d)\d{10,}(?!\d)', str(slash.SlashCmd('/upwell seed astrahus CodexDockedAudit14959Native')))
    if not seeded:
        raise RuntimeError('Disposable Astrahus was not created')
    structure = long(seeded.group(0))
    try:
        slash.SlashCmd('/tr me %d' % structure)
        wait_for(lambda: session.structureid == structure and view.IsPrimaryViewActive('hangar') and not view.HasActiveTransition())
        controller = StructureController(structure)
        control = controller.HasDockModes()
        captions = [GetByLabel('UI/Station/ViewOutside')]
        controller.ChangeDockedMode(view)
        wait_for(lambda: view.IsPrimaryViewActive('structure') and not view.HasActiveTransition())
        ballpark = sm.GetService('michelle').GetBallpark()
        observed = bool(ballpark and ballpark.GetBall(structure))
        captions.append(GetByLabel('UI/Station/ViewHangar'))
        controller.ChangeDockedMode(view)
        wait_for(lambda: view.IsPrimaryViewActive('hangar') and not view.HasActiveTransition())
        captions.append(GetByLabel('UI/Station/ViewOutside'))
        return dict(station=station, structure=structure, npcControl=npc, upwellControl=control,
                    captions=captions, exteriorObserver=observed, docked=session.structureid == structure)
    finally:
        slash.SlashCmd('/tr me %d' % station)
        wait_for(lambda: session.stationid == station)
        slash.SlashCmd('/upwell remove %d' % structure)


result = observe()