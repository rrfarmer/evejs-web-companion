"""Measure the Combat Log Quick Filter's reload and clear behavior."""
import blue
import eveicon
from eve.client.script.ui.shared.neocom.charsheet.combatLogPanel import CombatLogPanel
from carbonui.primitives.container import Container

host = Container()
panel = CombatLogPanel(parent=host)
edit = panel.killReportQuickFilter
calls = []
edit.ReloadFunction = lambda: calls.append(edit.GetValue())
try:
    blue.pyos.synchro.SleepWallclock(500)
    initial = list(calls)
    edit.SetValue('Rif')
    edit.OnChange()
    blue.pyos.synchro.SleepWallclock(80)
    early = list(calls)
    edit.SetValue('Rifter')
    edit.OnChange()
    blue.pyos.synchro.SleepWallclock(500)
    settled = list(calls)
    edit.RegisterInput()
    edit.SetValue('Dramiel')
    edit.OnChange()
    edit.RegisterInput()
    entered = list(calls)
    edit.OnClearButtonClick()
    blue.pyos.synchro.SleepWallclock(500)
    result = dict(station=session.stationid, width=edit.width, icon=eveicon.search.resolve(16),
                  initial=initial, early=early, settled=settled, entered=entered,
                  cleared=list(calls), value=edit.GetValue())
finally:
    host.Close()
