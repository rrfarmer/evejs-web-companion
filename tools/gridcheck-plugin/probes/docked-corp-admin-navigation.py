"""Read the installed Corporation window's Administration side navigation for the observer's own roles."""
import blue
from eve.client.script.ui.shared.neocom.corporation.corporationWindow import CorporationWindow
from eve.client.script.ui.shared.neocom.corporation.corpPanelConst import CorpPanel


def texts(container, out, depth=0):
    for child in getattr(container, 'children', []) or []:
        name = getattr(child, 'name', '')
        text = getattr(child, 'text', None)
        if text and isinstance(text, basestring):
            out.append((depth, name, text))
        texts(child, out, depth + 1)
    return out


def tree(node):
    return [dict(id=child.GetID(), label=child.GetLabel(), children=[c.GetID() for c in child.children])
            for child in node.children]


window = CorporationWindow.GetIfOpen()
if window is None:
    window = CorporationWindow.Open()
for tick in range(60):
    if getattr(window, 'navigation_tree_data', None) is not None and window.navigation_tree_data.GetChildByID(CorpPanel.CORPORATION):
        break
    blue.pyos.synchro.SleepWallclock(150)
admin = window.navigation_tree_data.GetChildByID(CorpPanel.ADMINISTRATION)
result = dict(corprole=str(session.corprole), corpid=session.corpid, admin_visible=admin is not None,
              admin_tree=tree(admin) if admin else None, can_see=window.can_see_admin_panels())
if admin:
    empty = [c.GetID() for c in admin.children if not c.HasChildren()]
    result['empty_nodes'] = empty
    if empty:
        try:
            window.SelectPanel(empty[0])
            result['empty_select'] = 'ok'
        except Exception as error:
            result['empty_select'] = '%s: %s' % (type(error).__name__, error)
        result['visible_panels'] = [pid for pid, panel in window.panels.items() if panel.display]
        blue.pyos.synchro.SleepWallclock(600)
        result['side_texts'] = [t for d, n, t in texts(window.side_navigation, [])]
        result['window_closed'] = bool(getattr(window, 'destroyed', False))
result = result
