"""Read native station service command descriptions and the current lobby tooltip rows."""
import blue
from carbonui.uicore import uicore
from eve.client.script.ui.control.tooltips import TooltipPanel
from eve.client.script.ui.shared.dockedUI.lobbyWnd import LobbyWnd
from eve.client.script.ui.station.stationServiceConst import serviceData


def text_rows(node):
    rows = []
    value = getattr(node, 'text', None)
    if isinstance(value, basestring) and value:
        rows.append(dict(text=unicode(value), color=list(node.GetRGBA()), size=list(node.GetAbsoluteSize())))
    for child in getattr(node, 'children', None) or []:
        rows.extend(text_rows(child))
    return rows


if not session.stationid:
    raise RuntimeError('Expected an NPC station')

for attempt in xrange(100):
    lobby = LobbyWnd.GetIfOpen()
    if lobby and lobby.serviceButtons.children:
        expected = {service.name for service in lobby.GetCurrentStationServices()}
        visible = {node.name: node for node in lobby.serviceButtons.children}
        if expected and expected.issubset(visible):
            break
    blue.synchro.SleepWallclock(200)
else:
    raise RuntimeError('NPC station services did not load')

commands = []
for service in serviceData:
    if not service.command or not service.stationServiceIDs:
        continue
    command = uicore.cmd.commandMap.GetCommandByName(service.command)
    row = dict(service=service.name, command=service.command, name=command.GetName(),
               shortcut=command.GetShortcutAsString(),
               description=command.GetDetailedDescription(),
               descriptionLabel=getattr(command.callback, 'detailedDescription', None)
               or getattr(command.callback, 'descriptionLabelPath', None), present=service.name in visible)
    if row['present']:
        button = visible[service.name]
        panel = TooltipPanel(parent=uicore.layer.abovemain, owner=button)
        try:
            button.LoadTooltipPanel(panel, button)
            blue.synchro.SleepWallclock(120)
            row['rows'] = text_rows(panel)
            row['size'] = list(panel.GetAbsoluteSize())
        finally:
            panel.Close()
    commands.append(row)

result = dict(station=session.stationid, pilot=session.charid, commands=commands)
