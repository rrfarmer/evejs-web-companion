"""Read the native docked Asset Safety tree and its personal and corporation stacks."""
from eve.client.script.ui.shared.inventory.treeData import TreeDataAssetSafety, TreeDataCorpAssetSafety

venue = session.stationid or session.structureid
if not venue:
    raise RuntimeError('Run this inventory observation while docked')


def read_items(controller):
    return [dict(id=row.itemID, location=row.locationID, owner=row.ownerID,
                 flag=row.flagID, type=row.typeID, quantity=row.stacksize)
            for row in controller.GetItems()]


tree = sm.GetService('inv').GetInvLocationTreeData()
roots = tree if isinstance(tree, list) else tree.GetChildren()
safety = next((node for node in roots if isinstance(node, TreeDataAssetSafety)), None)
wraps = []
if safety:
    for node in safety.GetChildren():
        corporate = isinstance(node, TreeDataCorpAssetSafety)
        entry = dict(id=node.itemID if corporate else node.invController.itemID, label=unicode(node.GetLabel()), corporate=corporate,
                     forceCollapsed=node.IsForceCollapsed())
        if corporate:
            entry['divisions'] = [
                dict(id=child.invController.divisionID, label=unicode(child.GetLabel()),
                     rows=read_items(child.invController))
                for child in node.GetChildren()]
        else:
            entry['rows'] = read_items(node.invController)
        wraps.append(entry)

result = dict(pilot=session.charid, corporation=session.corpid, venue=venue,
              root=unicode(safety.GetLabel()) if safety else None, wraps=wraps)
