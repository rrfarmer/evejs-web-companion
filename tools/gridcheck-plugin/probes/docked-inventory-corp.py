"""The docked Inventory window (invWindow.InventoryPrimary): its tree with the Corporation hangars entry expanded (its
TreeViewEntry ShowChildren, HideChildren again after), then its right pane and its tree rows as docked-inventory-right.py reads them. Opened with uicore.cmd.OpenInventory
if it was not open (closed again at the end). The named parts' places (sr.main, dividerCont, rightCont, topRightCont2,
bottomRightCont, tree, treeBottomCont, capacityGauge, quickFilter, invCont, the top action container); rightCont walked (displayed
children with their background lists - class, name, place relative to the window, text, texture, colour, font size - depth 14, the
first 160); the tree walked for its TreeViewEntry rows only (class, place, label, level, selected, icon texture, data id).
Nothing is moved, nothing selected."""
import blue
from carbonui.uicore import uicore
from eve.client.script.ui.shared.inventory.invWindow import InventoryPrimary

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def text(v):
    try:
        return unicode(v)[:60].encode('utf-8')
    except Exception:
        return str(v)[:60]

def measure():
    opened = InventoryPrimary.GetIfOpen()
    if opened is None:
        uicore.cmd.OpenInventory()
        blue.synchro.SleepWallclock(2500)
    wnd = InventoryPrimary.GetIfOpen()
    if wnd is None:
        return {'fixtureError': 'no inventory window'}
    try:
        blue.synchro.SleepWallclock(1500)
        wl, wt, ww, wh = wnd.GetAbsolute()
        def rect(o):
            r = safe(lambda: o.GetAbsolute())
            return [r[0] - wl, r[1] - wt, r[2], r[3]] if isinstance(r, tuple) else r
        rows = []
        def walk(o, d=0, bg=False):
            if d > 14 or len(rows) >= 160:
                return
            if not bg and not getattr(o, 'display', True):
                return
            rel = rect(o)
            row = [d, ('bg:' if bg else '') + type(o).__name__, text(getattr(o, 'name', ''))[:26], rel]
            t = getattr(o, 'text', None)
            if isinstance(t, basestring) and t.strip():
                row.append('t:' + text(t)[:44])
            if hasattr(o, 'texturePath'):
                tex = safe(lambda: o.texturePath)
                if tex and not str(tex).startswith('error'):
                    row.append('x:' + text(tex)[-46:])
            if hasattr(o, 'GetRGBA'):
                row.append('c:' + str(safe(lambda: [round(v, 3) for v in o.GetRGBA()])))
            fs = getattr(o, 'fontsize', None)
            if fs:
                row.append('f:' + str(fs))
            if isinstance(rel, list) and rel[2] > 0 and rel[3] > 0:
                rows.append(row)
            for b in (getattr(o, 'background', None) or []):
                walk(b, d + 1, True)
            for c in (getattr(o, 'children', None) or []):
                walk(c, d + 1)
        walk(wnd.rightCont)
        parts = {}
        for key in ('sr.main', 'dividerCont', 'rightCont', 'topRightCont2', 'bottomRightCont', 'tree', 'treeBottomCont', 'capacityGauge',
                    'quickFilter', 'invCont', '_top_action_container', 'specialActionsCont'):
            o = wnd.sr.main if key == 'sr.main' else getattr(wnd, key, None)
            if o is not None:
                parts[key] = [type(o).__name__, rect(o), getattr(o, 'display', None)]
        entries = []
        def twalk(o, d=0):
            if d > 30 or len(entries) >= 80:
                return
            if not getattr(o, 'display', True):
                return
            if 'TreeViewEntry' in type(o).__name__:
                lab = getattr(o, 'label', None)
                icon = getattr(o, 'icon', None)
                entries.append([d, type(o).__name__, rect(o), text(getattr(lab, 'text', '')) if lab is not None else None,
                                text(safe(lambda: o.data.GetLabel())), safe(lambda: o.level), safe(lambda: o.isSelected),
                                text(safe(lambda: icon.texturePath))[-40:] if icon is not None else None, text(safe(lambda: o.data.GetID()))])
            for c in (getattr(o, 'children', None) or []):
                twalk(c, d + 1)
        office = safe(lambda: sm.GetService('officeManager').GetCorpOfficeAtLocation())
        corp = safe(lambda: wnd.GetTreeEntryByID(('StationCorpHangars', office.officeID))) if office is not None else None
        if isinstance(corp, list):
            for e in corp:
                safe(lambda: e.ShowChildren())
            blue.synchro.SleepWallclock(2000)
        try:
            twalk(wnd.tree)
        finally:
            if isinstance(corp, list):
                for e in corp:
                    safe(lambda: e.HideChildren())
        return dict(office=str(office)[:120], corpEntries=str(corp)[:120], station=session.stationid, rect=[wl, wt, ww, wh], wasOpen=opened is not None, invID=text(getattr(wnd, 'currInvID', None)),
                    parts=parts, entries=entries, rows=rows)
    finally:
        if opened is None:
            safe(lambda: wnd.Close())

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
