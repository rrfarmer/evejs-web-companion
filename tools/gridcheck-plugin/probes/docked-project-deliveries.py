"""Observe the native corporation Projects hangar and the type quantities it can accept."""
from eve.client.script.environment.invControllers import StationCorpHangar, StructureCorpHangar

venue = session.stationid or session.structureid
if not venue:
    raise RuntimeError('Run this observation while docked')
office = sm.GetService('officeManager').GetCorpOfficeAtLocation()
if not office:
    raise RuntimeError('No corporation office at the current location')

division = const.corpDivisionsByFlag[const.flagCorpGoalDeliveries]
controller = (StationCorpHangar if session.stationid else StructureCorpHangar)(office.officeID, division)
rows = [dict(id=row.itemID, owner=row.ownerID, location=row.locationID,
             flag=row.flagID, type=row.typeID, quantity=row.stacksize)
        for row in controller.GetItems()]
pending = [dict(type=typeID, quantity=quantity) for typeID, quantity
           in sorted(controller.goals.get_items_pending_delivery(office.officeID).items())]

result = dict(pilot=session.charid, corporation=session.corpid, venue=venue,
              office=office.officeID, label=unicode(controller.GetName()),
              flag=controller.locationFlag, division=division, pending=pending, rows=rows)
