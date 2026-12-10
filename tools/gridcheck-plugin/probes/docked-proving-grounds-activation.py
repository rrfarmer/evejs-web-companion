"""Observe the Proving Grounds inventory action and activation window while docked."""
import blue
import evetypes
import localization
from menucheckers.itemCheckers import ItemChecker
from inventorycommon import const as invconst
from pvpFilaments.client import PVPFilamentActivationWindow, PVPFilamentEventWindow
from pvpFilaments.common.constants import DEFAULT_PVP_CONTENT_DURATION
from pvpFilaments.error import PVPJumpError
from utillib import KeyVal


class EventRecord(dict):
    __getattr__ = dict.__getitem__


def observe():
    service = sm.GetService('pvpFilamentSvc')
    live = list(service.GetActiveEvents())
    recent = service.GetMostRecentEvent()
    type_id = recent['filamentTypeID']
    item = KeyVal(itemID=9900000014970, typeID=type_id, ownerID=session.charid, flagID=4,
                  locationID=session.stationid, groupID=evetypes.GetGroupID(type_id),
                  categoryID=evetypes.GetCategoryID(type_id), stacksize=1)
    outside = KeyVal(item)
    outside.ownerID = 140000001
    cargo = KeyVal(item)
    cargo.locationID = session.shipid
    cargo.flagID = 5
    maintenance = KeyVal(cargo)
    maintenance.flagID = invconst.flagShipHangar
    remote = KeyVal(item)
    remote.locationID = session.stationid + 1
    original_active = service.GetActiveEvents
    try:
        service.OpenPVPfilamentWindow(item)
        wnd = PVPFilamentActivationWindow.GetIfOpen()
        inactive = dict(eventActive=wnd._controller.is_event_active, text=wnd._controller.inActiveText,
                        width=wnd.width, height=wnd.height, hasJump=hasattr(wnd, 'bottomCont'),
                        hasTimer=hasattr(wnd, 'mainCont'))
        wnd.Close()
        # The live schedule is empty. Reuse its recent event record to observe the docked active-event layout.
        event = EventRecord(recent if isinstance(recent, dict) else vars(recent))
        event.setdefault('filamentDescriptionID', event['eventDescriptionID'])
        event.setdefault('restrictionsDescriptionID', event['shipRestrictionsHintID'])
        service.GetActiveEvents = lambda: [event]
        service.OpenPVPfilamentWindow(item)
        wnd = PVPFilamentActivationWindow.GetIfOpen()
        controller = wnd._controller
        docked = any(error == PVPJumpError.SHIP_IS_DOCKED for error, args in controller.errors)
        wnd._OpenInfoWindow()
        details = PVPFilamentEventWindow.GetIfOpen()
        active = dict(eventActive=controller.is_event_active, dockedError=docked, text=controller.GetText(),
                      timer=controller.killTimerDescription, duration=DEFAULT_PVP_CONTENT_DURATION,
                      dockedText=localization.GetByLabel('UI/RandomJump/Error/ShipIsDocked', charID=session.charid),
                      infoType=details._controller.filament_type_id, infoTitle=details._controller.event_title,
                      ready=controller.isReady)
        return dict(station=session.stationid, groupID=item.groupID, typeID=type_id, liveActive=len(live),
                    own=bool(ItemChecker(item).OfferPVPFilamentKey()),
                    other=bool(ItemChecker(outside).OfferPVPFilamentKey()),
                    cargo=bool(ItemChecker(cargo).OfferPVPFilamentKey()),
                    maintenance=bool(ItemChecker(maintenance).OfferPVPFilamentKey()),
                    remote=bool(ItemChecker(remote).OfferPVPFilamentKey()),
                    locations=dict(ship=session.shipid, station=session.stationid, structure=session.structureid,
                                   system=session.solarsystemid, maintenanceItem=maintenance.locationID,
                                   maintenanceFlag=maintenance.flagID,
                                   maintenanceLocal=bool(ItemChecker(maintenance).IsInPilotLocation())),
                    inactive=inactive, active=active)
    finally:
        service.GetActiveEvents = original_active
        PVPFilamentEventWindow.CloseIfOpen()
        PVPFilamentActivationWindow.CloseIfOpen()


result = observe()
