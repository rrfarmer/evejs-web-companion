"""Read the native Inventory corporation office tree and its current division stacks."""
from eve.client.script.ui.shared.inventory.treeData import TreeDataStationCorp

venue = session.stationid or session.structureid
if not venue:
    raise RuntimeError('Run this inventory observation while docked')

office = sm.GetService('officeManager').GetCorpOfficeAtLocation()
tree = sm.GetService('inv').GetInvLocationTreeData()
roots = tree if isinstance(tree, list) else tree.GetChildren()
corporation = next((node for node in roots if isinstance(node, TreeDataStationCorp)), None)
divisions = []
if corporation:
    for child in corporation.GetChildren():
        controller = getattr(child, 'invController', None)
        division = getattr(controller, 'divisionID', None)
        if division is None:
            continue
        items = [dict(id=row.itemID, location=row.locationID, owner=row.ownerID,
                      flag=row.flagID, type=row.typeID, quantity=row.stacksize)
                 for row in controller.GetItems()]
        divisions.append(dict(division=division, label=unicode(child.GetLabel()), rows=items))

result = dict(pilot=session.charid, corporation=session.corpid, venue=venue,
              office=office.officeID if office else None, root=unicode(corporation.GetLabel()) if corporation else None,
              divisions=divisions)
