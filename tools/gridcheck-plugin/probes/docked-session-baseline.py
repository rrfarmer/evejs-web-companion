"""Measure the live docked lobby and inventory roots without changing pilot state."""
from eve.client.script.ui.shared.dockedUI.controllers.stationController import StationController
from eve.client.script.ui.shared.dockedUI.controllers.structureController import StructureController

if session.structureid:
    controller = StructureController(session.structureid)
    services = controller.GetServicesInStructure()
    venue = 'structure'
elif session.stationid:
    controller = StationController(session.stationid)
    services = controller.GetServicesInStation()
    venue = 'station'
else:
    raise RuntimeError('Run with a docked pilot')

tree = sm.GetService('inv').GetInvLocationTreeData()
roots = tree if isinstance(tree, list) else tree.GetChildren()
result = dict(
    venue=venue,
    station=session.stationid,
    structure=session.structureid,
    system=session.solarsystemid2,
    character=session.charid,
    active_ship=session.shipid,
    guests=sorted(controller.GetGuests()),
    services=[dict(id=row.serviceID, label=unicode(row.label),
                   available=bool(controller.GetCurrentStateForService(row.serviceID).isEnabled)
                   if venue == 'structure' else True) for row in services],
    roots=[dict(kind=type(row).__name__, label=unicode(row.GetLabel())) for row in roots],
)
