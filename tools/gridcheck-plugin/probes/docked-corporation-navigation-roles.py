"""Read the live docked Corporation window navigation and its role inputs."""
from eve.client.script.ui.shared.neocom.corporation.corporationWindow import CorporationWindow

def read_node(node):
    return {'id': node.GetID(), 'label': unicode(node.GetLabel()),
            'children': [read_node(child) for child in node.GetChildren()]}

if session.stationid is None and session.structureid is None:
    raise RuntimeError('Dock the current pilot before measuring Corporation navigation')

existing = CorporationWindow.GetIfOpen()
window = CorporationWindow.Open()
try:
    result = {'character': session.charid, 'corporation': session.corpid,
              'alliance': session.allianceid, 'station': session.stationid,
              'structure': session.structureid, 'roles': str(session.corprole),
              'grantable': [str(mask) for mask in window.corpSvc.GetMyGrantableRoles()],
              'tree': [read_node(node) for node in window.navigation_tree_data.GetChildren()]}
finally:
    if existing is None:
        window.Close()
