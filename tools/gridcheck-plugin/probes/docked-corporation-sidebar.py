"""Measure Corporation sidebar pinning, hover and compact dimensions on the installed client."""
import blue
from eve.client.script.ui.shared.neocom.corporation import corpUISettings
from eve.client.script.ui.shared.neocom.corporation.corporationWindow import CorporationWindow

if not session.stationid:
    raise RuntimeError('Dock before measuring the Corporation sidebar')
setting = corpUISettings.corp_side_navigation_always_expanded_setting
original = setting.get()
existing = CorporationWindow.GetIfOpen()
window = CorporationWindow.Open()
split = window.split_view
entry = window.side_navigation._footer.children[0]

def sample():
    blue.pyos.synchro.SleepWallclock(350)
    return {'pinned': bool(setting.get()), 'expanded': bool(split.expanded),
            'mode': str(split.panel_mode), 'content_pad_left': split.content.padLeft,
            'panel_width': split.panel.width}

try:
    setting.set(True)
    pinned = sample()
    entry._expand_clicked()
    compact = sample()
    split._panel_mouse_enter()
    hover = sample()
    split._panel_mouse_exit()
    left = sample()
    split._panel_mouse_enter()
    entry._expand_clicked()
    repinned = sample()
    result = {'station': session.stationid, 'widths': [split.compact_panel_width, split.expanded_panel_width],
              'pinned': pinned, 'compact': compact, 'hover': hover, 'left': left, 'repinned': repinned}
finally:
    setting.set(original)
    if existing is None:
        window.Close()
