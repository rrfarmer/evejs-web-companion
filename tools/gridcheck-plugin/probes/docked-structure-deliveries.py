"""Observe the native Item hangar and personal Deliveries controllers while docked Upwell."""
from eve.client.script.environment.invControllers import StructureDeliveriesHangar, StructureItemHangar

venue = session.structureid
if not venue:
    raise RuntimeError('Run this observation while docked in an Upwell structure')


def read_inventory(controller):
    return dict(label=unicode(controller.GetName()), flag=controller.locationFlag,
                rows=[dict(id=row.itemID, owner=row.ownerID, location=row.locationID,
                           flag=row.flagID, type=row.typeID, quantity=row.stacksize)
                      for row in controller.GetItems()])


result = dict(pilot=session.charid, venue=venue,
              items=read_inventory(StructureItemHangar(venue)),
              deliveries=read_inventory(StructureDeliveriesHangar(venue)))
