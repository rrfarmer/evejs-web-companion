"""The Neocom's EVE menu as the client holds it (neocomSvc.GetEveMenuBtnDataRoot): each group in order with its children in
order - id, label, type, whether visible / available where the button data says - then the bottom buttons; read with the
menu's panel open (neocomSvc.ShowEveMenu; the Neocom first created where the client has none - CreateNeocom): the root, and the open panel's texts in order (each group's entry panel opened - PanelEntryGroup.ToggleNeocomPanel - to read its drawn
entries' labels and icons, a group with none opened again after a longer wait; each group's button data children with
whether uicore.cmd has their command; the panel's own entries - groups, spacers, footer - with label and icon; the search field - its height, hint, focus, its parts' tree - the panel's geometry, and the rows PanelEveMenu.OnSearchEdit
lists for a few filters; every CloseAllPanels, ClosePanel, OnGlobalMouseDown and PanelEveMenu.Close call recorded from ShowEveMenu on,
the mouse downs and OnNeocomButtonsRecreated - the new Neocom's UpdateButtons - held from closing the panel while it is read), then the panel shut (ToggleEveMenu)."""
import blue, localization

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def text(v):
    if v is None:
        return None
    try:
        return unicode(v)[:80].encode('utf-8')
    except Exception:
        return str(v)[:80]

def label_of(node):
    for attr in ('label', '_label'):
        v = getattr(node, attr, None)
        if v:
            return text(v)
    if hasattr(node, 'GetLabel'):
        return safe(lambda: text(node.GetLabel()))
    return None

def flag(node, names):
    for n in names:
        if hasattr(node, n):
            v = getattr(node, n)
            return safe(lambda: bool(v() if callable(v) else v))
    return None

def children_of(node):
    if hasattr(node, 'GetChildren'):
        got = safe(lambda: list(node.GetChildren()))
        if isinstance(got, list) and got:
            return got
    v = getattr(node, '_children', None)
    return list(v) if v is not None else []

def describe(node):
    return dict(id=safe(lambda: text(node.id)), label=label_of(node), cls=type(node).__name__, btnType=safe(lambda: node.btnType),
                visible=flag(node, ('IsVisible', 'isVisible', 'visible')), available=flag(node, ('IsAvailable', 'isAvailable')),
                cmd=safe(lambda: text(getattr(node, 'cmdName', None))))

def panel_texts(o, out, depth=0):
    if depth > 16:
        return
    t = getattr(o, 'text', None)
    if isinstance(t, basestring) and t and safe(lambda: bool(o.display)) is True:
        out.append([type(o).__name__, text(t)])
    for c in (getattr(o, 'children', None) or []):
        panel_texts(c, out, depth + 1)

def menu_of(row):
    out = []
    m = safe(lambda: row.GetMenu())
    if m is not None and not isinstance(m, (list, basestring)) and hasattr(m, '__iter__'):
        m = safe(lambda: list(m))
    if not isinstance(m, list):
        return m
    for e in m:
        if e is None:
            out.append(None)
            continue
        if isinstance(e, tuple):
            lbl = e[0]
            label = safe(lambda: text(lbl)) if isinstance(lbl, basestring) else safe(lambda: text(localization.GetByLabel(lbl[0])) if isinstance(lbl, tuple) else text(getattr(lbl, 'text', None) or unicode(lbl)))
            out.append(dict(kind='tuple', label=label, labelType=type(lbl).__name__, fn=safe(lambda: getattr(e[1], '__name__', str(e[1])[:60])), args=safe(lambda: len(e[2]) if len(e) > 2 else 0)))
        else:
            out.append(dict(kind=type(e).__name__, label=safe(lambda: text(e.GetText() if hasattr(e, 'GetText') else getattr(e, 'text', None))), view=safe(lambda: getattr(getattr(e, 'menuEntryViewClass', None), '__name__', None)),
                            sub=safe(lambda: type(e.subMenuData).__name__), enabled=safe(lambda: getattr(e, 'enabled', None))))
    return out

def measure():
    neocom = sm.GetService('neocom')
    created = False
    if getattr(neocom, 'neocomContainer', None) is None:
        neocom.CreateNeocom()
        created = True
        blue.synchro.SleepWallclock(2000)
    import traceback
    from eve.client.script.ui.shared.neocom.neocom import neocomPanels
    closes = []
    t0 = [blue.os.GetWallclockTime()]
    def stamp():
        return (blue.os.GetWallclockTime() - t0[0]) / 10000
    def tb():
        return [l.strip()[:140] for l in traceback.format_stack()[-7:-1]]
    origCloseAll = neocom.CloseAllPanels
    origClosePanel = neocom.ClosePanel
    origMouseDown = neocom.OnGlobalMouseDown
    origMenuClose = neocomPanels.PanelEveMenu.Close
    def closeAll(*a, **k):
        closes.append(dict(fn='CloseAllPanels', ms=stamp(), stack=tb()))
        return origCloseAll(*a, **k)
    def closePanel(*a, **k):
        closes.append(dict(fn='ClosePanel', ms=stamp(), stack=tb()))
        return origClosePanel(*a, **k)
    def mouseDown(cont, *a, **k):
        closes.append(dict(fn='OnGlobalMouseDown', ms=stamp(), cont=safe(lambda: '%s %s' % (type(cont).__name__, text(cont.name)))))
        return HOLD[0] or origMouseDown(cont, *a, **k)
    def menuClose(self, *a, **k):
        closes.append(dict(fn='PanelEveMenu.Close', ms=stamp(), stack=tb()))
        return origMenuClose(self, *a, **k)
    origRecreated = neocom.OnNeocomButtonsRecreated
    def recreated(*a, **k):
        closes.append(dict(fn='OnNeocomButtonsRecreated', ms=stamp(), held=HOLD[0]))
        if not HOLD[0]:
            return origRecreated(*a, **k)
    HOLD = [True]
    neocom.OnNeocomButtonsRecreated = recreated
    neocom.CloseAllPanels = closeAll
    neocom.ClosePanel = closePanel
    neocom.OnGlobalMouseDown = mouseDown
    neocomPanels.PanelEveMenu.Close = menuClose
    try:
        return measure_open(neocom, created, closes, stamp, HOLD)
    finally:
        neocom.CloseAllPanels = origCloseAll
        neocom.ClosePanel = origClosePanel
        neocom.OnGlobalMouseDown = origMouseDown
        neocomPanels.PanelEveMenu.Close = origMenuClose
        neocom.OnNeocomButtonsRecreated = origRecreated

def measure_open(neocom, created, closes, stamp, HOLD):
    t_show = stamp()
    panel = neocom.ShowEveMenu()
    samples = []
    t_open = blue.os.GetWallclockTime()
    for i in range(14):
        rows = list(getattr(getattr(panel, 'main', None), 'children', None) or [])
        samples.append(dict(ms=(blue.os.GetWallclockTime() - t_open) / 10000, panel=safe(lambda: round(panel.opacity, 3)),
                            rows=[safe(lambda: round(r.opacity, 3)) for r in rows[:4]] + [safe(lambda: round(rows[-1].opacity, 3))] if rows else []))
        blue.synchro.SleepWallclock(50)
    blue.synchro.SleepWallclock(800)
    waited = 1500
    while waited < 7500 and not list(getattr(getattr(panel, 'main', None), 'children', None) or []):
        blue.synchro.SleepWallclock(500)
        waited += 500
    states = dict(waited=waited, panelDestroyed=safe(lambda: bool(panel.destroyed)), panelDisplay=safe(lambda: bool(panel.display)),
                  parent=safe(lambda: type(panel.parent).__name__), open=safe(lambda: neocom.IsEveMenuOpen() if hasattr(neocom, 'IsEveMenuOpen') else None))
    texts = []
    safe(lambda: panel_texts(panel, texts))
    def tree(o, depth=0):
        if depth > 5 or o is None:
            return None
        node = dict(cls=type(o).__name__, name=safe(lambda: text(o.name)), abs=safe(lambda: list(o.GetAbsolute())),
                    display=safe(lambda: bool(o.display)), align=safe(lambda: o.align), pad=safe(lambda: [o.padLeft, o.padTop, o.padRight, o.padBottom]))
        for attr in ('texturePath', 'text', 'fontsize', 'fontSize', 'opacity', 'clipChildren'):
            if hasattr(o, attr):
                node[attr] = safe(lambda: text(getattr(o, attr)) if attr in ('texturePath', 'text') else getattr(o, attr))
        if hasattr(o, 'GetRGBA'):
            node['rgba'] = safe(lambda: [round(x, 3) for x in o.GetRGBA()])
        kids = [tree(c, depth + 1) for c in (getattr(o, 'children', None) or [])]
        if kids:
            node['children'] = kids
        bg = [tree(c, depth + 1) for c in (getattr(o, 'background', None) or [])]
        if bg:
            node['background'] = bg
        return node
    geometry = dict(panel=safe(lambda: list(panel.GetAbsolute())), clip=safe(lambda: panel.clipChildren), desktop=safe(lambda: [uicore.desktop.width, uicore.desktop.height]),
                    neocom=safe(lambda: list(neocom.neocomContainer.GetAbsolute())), main=safe(lambda: list(panel.main.GetAbsolute())),
                    mainContentHeight=safe(lambda: sum(c.height for c in panel.main.children)), width=safe(lambda: panel.width), left=safe(lambda: panel.left), top=safe(lambda: panel.top), height=safe(lambda: panel.height), requiredWidths=safe(lambda: [[text(getattr(getattr(c, 'label', None), 'text', None)), c.GetRequiredWidth()] for c in panel.main.children if hasattr(c, 'GetRequiredWidth')]), firstEntry=safe(lambda: list(panel.main.children[0].GetAbsolute())), fieldAbs=safe(lambda: list(panel.search_edit.GetAbsolute())), field=tree(getattr(panel, 'search_edit', None)))
    def look(o):
        if o is None:
            return None
        d = dict(cls=type(o).__name__)
        for n in ('opacity', 'effectOpacity', 'saturation', 'glowBrightness', 'isLightBackground', 'isInFocus', 'padBottom', 'spriteEffect', 'blendMode'):
            if hasattr(o, n):
                d[n] = safe(lambda: getattr(o, n))
        if hasattr(o, 'GetRGBA'):
            d['rgba'] = safe(lambda: [round(x, 4) for x in o.GetRGBA()])
        d['abs'] = safe(lambda: list(o.GetAbsolute()))
        return d
    from eve.client.script.ui.shared.neocom.neocom.neocomSettings import neocom_light_background_setting as lightSetting
    ncu = getattr(getattr(neocom, 'neocomContainer', None), 'blurredUnderlay', None)
    lightRead = dict(before=safe(lambda: lightSetting.get()), on=dict(neocom=look(ncu), panel=look(getattr(panel, '_blurred_underlay', None))))
    safe(lambda: lightSetting.disable())
    blue.synchro.SleepWallclock(800)
    lightRead['off'] = dict(setting=safe(lambda: lightSetting.get()), neocom=look(ncu), panel=look(getattr(panel, '_blurred_underlay', None)))
    safe(lambda: lightSetting.enable())
    blue.synchro.SleepWallclock(800)
    lightRead['after'] = dict(setting=safe(lambda: lightSetting.get()), neocom=look(ncu), panel=look(getattr(panel, '_blurred_underlay', None)))
    rows0 = list(getattr(getattr(panel, 'main', None), 'children', None) or [])
    row = rows0[0] if rows0 else None
    und = getattr(row, 'underlay', None)
    lbl0 = getattr(row, 'label', None)
    ico0 = getattr(row, 'icon', None)
    looks = dict(panelUnderlay=look(getattr(panel, '_blurred_underlay', None)), panelBackground=[look(b) for b in (getattr(panel, 'background', None) or [])],
                 lightSetting=safe(lambda: __import__('eve.client.script.ui.shared.neocom.neocom.neocomSettings', fromlist=['x']).neocom_light_background_setting.get()),
                 idle=dict(underlay=look(und), label=look(lbl0), icon=look(ico0)))
    safe(lambda: und.set_hovered(True, animate=False))
    safe(lambda: lbl0.SetRGBA(*__import__('eve.client.script.ui.eveColor', fromlist=['x']).WHITE))
    looks['hovered'] = dict(underlay=look(und))
    safe(lambda: und.set_hovered(False, animate=False))
    safe(lambda: und.select(animate=False))
    looks['selected'] = dict(underlay=look(und))
    safe(lambda: und.deselect(animate=False))
    looks['tungsten'] = safe(lambda: list(__import__('eve.client.script.ui.eveColor', fromlist=['x']).TUNGSTEN_GREY))
    looks['focusDark'] = safe(lambda: list(__import__('eve.client.script.ui.eveThemeColor', fromlist=['x']).THEME_FOCUSDARK))
    rowMenus = {}
    for idx in (0, 1, 9, 11, 13, 16):
        r = rows0[idx] if len(rows0) > idx else None
        if r is not None:
            rowMenus['%d %s' % (idx, text(getattr(getattr(r, 'label', None), 'text', None)))] = menu_of(r)
    barMenus = []
    def walk_buttons(o, where, depth=0):
        if depth > 8 or o is None:
            return
        for c in list(getattr(o, 'children', None) or []):
            if hasattr(c, 'GetMenu') and hasattr(c, 'btnData'):
                barMenus.append(dict(where=where, id=safe(lambda: text(c.btnData.id)), cls=type(c).__name__, label=safe(lambda: text(c.btnData.label)),
                                     btnType=safe(lambda: c.btnData.btnType), y=safe(lambda: c.GetAbsolute()[1]), menu=menu_of(c)))
            else:
                walk_buttons(c, where, depth + 1)
    nc = getattr(neocom, 'neocomContainer', None)
    for attr in ('eveMenuBtn', 'charSheetBtn', 'skillPlannerBtn'):
        b = getattr(nc, attr, None)
        if b is not None:
            barMenus.append(dict(where=attr, id=safe(lambda: text(b.btnData.id)), cls=type(b).__name__, y=safe(lambda: b.GetAbsolute()[1]), menu=menu_of(b)))
    walk_buttons(getattr(nc, 'buttonCont', None), 'buttonCont')
    walk_buttons(getattr(nc, 'fixedButtonCont', None), 'fixedButtonCont')
    drawn = []
    for e in list(getattr(getattr(panel, 'main', None), 'children', None) or []):
        lbl = getattr(e, 'label', None)
        ico = getattr(e, 'icon', None)
        btn = getattr(e, 'btnData', None)
        drawn.append(dict(cls=type(e).__name__, id=safe(lambda: text(btn.id)) if btn is not None else None, label=text(getattr(lbl, 'text', None)),
                          icon=safe(lambda: text(ico.texturePath)) if ico is not None else None, height=safe(lambda: e.height)))
    hovered = []
    for g in list(getattr(getattr(panel, 'main', None), 'children', None) or []):
        if type(g).__name__ != 'PanelEntryGroup':
            continue
        safe(lambda: g.ToggleNeocomPanel())
        blue.synchro.SleepWallclock(700)
        sub = getattr(g, '_openNeocomPanel', None)
        tries = 1
        if not list(getattr(getattr(sub, 'main', None), 'children', None) or []):
            safe(lambda: neocom.CloseChildrenPanels(g.btnData.parent))
            blue.synchro.SleepWallclock(500)
            safe(lambda: g.ToggleNeocomPanel())
            blue.synchro.SleepWallclock(2000)
            sub = getattr(g, '_openNeocomPanel', None)
            tries = 2
        entries = []
        for e in list(getattr(getattr(sub, 'main', None), 'children', None) or []):
            lbl = getattr(e, 'label', None)
            ico = getattr(e, 'icon', None)
            entries.append(dict(cls=type(e).__name__, id=safe(lambda: text(e.btnData.id)), label=text(getattr(lbl, 'text', None)),
                                icon=safe(lambda: text(ico.texturePath)) if ico is not None else None, abs=safe(lambda: list(e.GetAbsolute())),
                                required=safe(lambda: e.GetRequiredWidth()), labelAbs=safe(lambda: list(lbl.GetAbsolute())), iconAbs=safe(lambda: list(ico.GetAbsolute()))))
        subRows = list(getattr(getattr(sub, 'main', None), 'children', None) or [])
        if subRows and len(rowMenus) < 9:
            rowMenus['%s / %s' % (text(g.btnData.label), text(getattr(getattr(subRows[0], 'label', None), 'text', None)))] = menu_of(subRows[0])
        cmds = []
        for c in children_of(g.btnData):
            cmds.append(dict(id=safe(lambda: text(c.id)), btnType=safe(lambda: c.btnType), cmd=safe(lambda: text(getattr(c, 'cmdName', None))),
                             executable=safe(lambda: bool(uicore.cmd.GetCommandToExecute(c.cmdName)))))
        hovered.append(dict(group=safe(lambda: text(g.btnData.label)), panel=type(sub).__name__, tries=tries, entries=entries, btnChildren=cmds,
                            groupAbs=safe(lambda: list(g.GetAbsolute())), subAbs=safe(lambda: list(sub.GetAbsolute())), subSize=safe(lambda: [sub.left, sub.top, sub.width, sub.height]),
                            subMain=safe(lambda: list(sub.main.GetAbsolute())), subMainPad=safe(lambda: [sub.main.padLeft, sub.main.padTop, sub.main.padRight, sub.main.padBottom])))
        def close_sub():
            sub.Close()
            if sub in neocom.currPanels:
                neocom.currPanels.remove(sub)
        safe(close_sub)
        g._openNeocomPanel = None
        blue.synchro.SleepWallclock(300)
    menuAfterGroups = dict(destroyed=safe(lambda: bool(panel.destroyed)), parent=safe(lambda: type(panel.parent).__name__))
    edit = getattr(panel, 'search_edit', None)
    search = dict(cls=type(edit).__name__, height=safe(lambda: edit.height), hint=safe(lambda: text(edit.hintText)),
                  focused=safe(lambda: uicore.registry.GetFocus() is edit), filters={})
    for f in ('mar', 'log', 'fit', 'mr', 'skin', 'zzz', 'set'):
        err = safe(lambda: panel.OnSearchEdit(f))
        blue.synchro.SleepWallclock(300)
        drawnRows = []
        for e in list(getattr(getattr(panel, 'function_container', None), 'children', None) or []):
            und = getattr(e, 'underlay', None)
            drawnRows.append(dict(label=text(getattr(getattr(e, 'label', None), 'text', None)), display=safe(lambda: bool(e.display)), abs=safe(lambda: list(e.GetAbsolute())),
                                  underlay=safe(lambda: type(und).__name__), selected=safe(lambda: [getattr(und, n) for n in ('isSelected', '_isSelected', 'selected', '_selected') if hasattr(und, n)]),
                                  underlayParts=safe(lambda: [[type(b).__name__, round(b.opacity, 3), [round(x, 3) for x in b.GetRGBA()] if hasattr(b, 'GetRGBA') else None] for b in (getattr(und, 'children', None) or []) + (getattr(und, 'background', None) or [])])))
        scored = safe(lambda: [text(c.label) for c in panel.GetFilterFunctionButtons(f)])
        collected = safe(lambda: len(panel.CollectCommands()))
        rows = []
        for e in list(getattr(getattr(panel, 'function_container', None), 'children', None) or []):
            rows.append([text(getattr(getattr(e, 'label', None), 'text', None)), safe(lambda: bool(e.display)), safe(lambda: e.height),
                         safe(lambda: bool(getattr(e, 'isSelected', False) or getattr(e, '_selected', False)))])
        search['filters'][f] = dict(drawnRows=drawnRows, err=err, scored=scored, collected=collected, rows=rows, idx=safe(lambda: panel.selection_idx), mainShown=safe(lambda: bool(panel.main.display)))
    safe(lambda: panel.OnSearchEdit(''))
    root = neocom.GetEveMenuBtnDataRoot()
    out = []
    for group in children_of(root):
        row = describe(group)
        row['children'] = [describe(c) for c in children_of(group)]
        out.append(row)
    safe(lambda: neocom.ToggleEveMenu())
    blue.synchro.SleepWallclock(500)
    alignRead = {}
    def read_align(tag):
        nc = neocom.neocomContainer
        p2 = neocom.ShowEveMenu()
        blue.synchro.SleepWallclock(900)
        d = dict(align=safe(lambda: nc.align), neocom=safe(lambda: list(nc.GetAbsolute())), panel=safe(lambda: list(p2.GetAbsolute())),
                 resizeLine=safe(lambda: [nc.resizeLine.align, list(nc.resizeLine.GetAbsolute())]), desktop=safe(lambda: [uicore.desktop.width, uicore.desktop.height]))
        grp = [c for c in (getattr(getattr(p2, 'main', None), 'children', None) or []) if type(c).__name__ == 'PanelEntryGroup']
        if grp:
            safe(lambda: grp[1].ToggleNeocomPanel())
            blue.synchro.SleepWallclock(600)
            sp = getattr(grp[1], '_openNeocomPanel', None)
            d['group'] = safe(lambda: list(grp[1].GetAbsolute()))
            d['groupPanel'] = safe(lambda: list(sp.GetAbsolute()))
            def cs():
                sp.Close()
                if sp in neocom.currPanels:
                    neocom.currPanels.remove(sp)
            safe(cs)
        safe(lambda: neocom.ToggleEveMenu())
        blue.synchro.SleepWallclock(400)
        alignRead[tag] = d
    safe(lambda: neocom.neocomContainer.SetAlignRight())
    blue.synchro.SleepWallclock(800)
    safe(lambda: read_align('right'))
    safe(lambda: neocom.neocomContainer.SetAlignLeft())
    blue.synchro.SleepWallclock(800)
    safe(lambda: read_align('left'))
    hideRead = dict(mouse=safe(lambda: [uicore.uilib.x, uicore.uilib.y]), mouseOver=safe(lambda: type(uicore.uilib.mouseOver).__name__), samples=[])
    nc2 = neocom.neocomContainer
    t_h = blue.os.GetWallclockTime()
    safe(lambda: nc2.SetAutoHideOn())
    for i in range(26):
        hideRead['samples'].append([(blue.os.GetWallclockTime() - t_h) / 10000, safe(lambda: nc2.left), safe(lambda: list(nc2.GetAbsolute())), safe(lambda: nc2.isHidden)])
        blue.synchro.SleepWallclock(100)
    t_u = blue.os.GetWallclockTime()
    safe(lambda: nc2.SetAutoHideOff())
    for i in range(5):
        hideRead['samples'].append(['off+%d' % ((blue.os.GetWallclockTime() - t_u) / 10000), safe(lambda: nc2.left), safe(lambda: list(nc2.GetAbsolute())), safe(lambda: nc2.isHidden)])
        blue.synchro.SleepWallclock(60)
    hideRead['width'] = safe(lambda: nc2.width)
    from eve.client.script.ui.shared.neocom.neocom.neocomSettings import neocom_width_setting as widthSetting
    def btns():
        out = []
        for b in [nc2.eveMenuBtn, nc2.charSheetBtn, nc2.skillPlannerBtn] + list(nc2.buttonCont.children)[:3]:
            ic = getattr(b, 'icon', None)
            out.append([safe(lambda: text(b.name)), safe(lambda: list(b.GetAbsolute())), safe(lambda: list(ic.GetAbsolute())) if ic is not None else None])
        return out
    widthRead = dict(bounds=safe(lambda: [widthSetting.min_value, widthSetting.max_value]) , locked=safe(lambda: nc2.IsSizeLocked()), before=dict(width=safe(lambda: nc2.width), buttons=btns()))
    def set_width(w):
        nc2.width = w
        nc2._ConstructCharCont()
        widthSetting.set(w)
        sm.ScatterEvent('OnNeocomResized')
    safe(lambda: set_width(64))
    blue.synchro.SleepWallclock(1500)
    widthRead['at64'] = dict(width=safe(lambda: nc2.width), setting=safe(lambda: widthSetting.get()), neocom=safe(lambda: list(nc2.GetAbsolute())), buttons=btns())
    from eve.client.script.ui.shared.neocom.calculator import Calculator
    def calc_place(tag):
        def run():
            if Calculator.GetIfOpen():
                Calculator.GetIfOpen().Close()
            w = Calculator.Open()
            blue.synchro.SleepWallclock(800)
            widthRead[tag] = dict(calc=list(w.GetAbsolute()), default=list(Calculator.GetDefaultSizeAndPosition()), side=list(Calculator.GetSideOffset()), width=nc2.width, align=nc2.align)
            w.Close()
            blue.synchro.SleepWallclock(300)
        safe(run)
    def bar_read():
        rows = []
        for c in list(nc2.buttonCont.children):
            bd = getattr(c, 'btnData', None)
            ind = getattr(c, 'buttonIndicator', None)
            rows.append(dict(name=safe(lambda: text(c.name)), cls=type(c).__name__, y=safe(lambda: c.GetAbsolute()[1]), open=safe(lambda: bool(bd.isOpen) if hasattr(bd, 'isOpen') else None),
                             children=safe(lambda: len(bd.children)), label=safe(lambda: text(bd.label)), indicator=safe(lambda: [ind.display, round(ind.opacity, 2), ind.height] if ind is not None else None)))
        return rows
    from eve.client.script.ui.shared.neocom.notepad import NotepadWindow
    openRead = dict(before=bar_read())
    def open_two():
        Calculator.Open()
        blue.synchro.SleepWallclock(600)
        NotepadWindow.Open()
        blue.synchro.SleepWallclock(1200)
    safe(open_two)
    openRead['opened'] = bar_read()
    def close_two():
        for cls in (Calculator, NotepadWindow):
            w = cls.GetIfOpen()
            if w:
                w.Close()
        blue.synchro.SleepWallclock(1200)
    safe(close_two)
    openRead['closed'] = bar_read()
    widthRead['openRead'] = openRead
    clickRead = []
    def click_read():
        w = Calculator.Open()
        blue.synchro.SleepWallclock(800)
        btn = [c for c in nc2.buttonCont.children if text(getattr(c, 'name', '')) == 'form.Calculator']
        b = btn[0] if btn else None
        def state(tag):
            ind = getattr(b, 'buttonIndicator', None)
            clickRead.append(dict(tag=tag, minimized=safe(lambda: w.IsMinimized()), front=safe(lambda: w.GetParentLayer().children[0] is w), display=safe(lambda: bool(w.display)),
                                  indicator=safe(lambda: [round(ind.opacity, 2), ind.height]) if ind is not None else None, minimizable=safe(lambda: w.minimizable)))
        state('opened')
        widthRead['openMenu'] = menu_of(b) if b is not None else None
        widthRead['wndMenu'] = safe(lambda: [e if e is None else (text(e[0]) if isinstance(e, tuple) and isinstance(e[0], basestring) else safe(lambda: text(localization.GetByLabel(e[0][0]))) if isinstance(e, tuple) else safe(lambda: text(e.GetText() if hasattr(e, 'GetText') else getattr(e, 'text', None)))) for e in (w.GetMenu() or [])])
        for i in range(2):
            safe(lambda: b.OnClickCommand())
            blue.synchro.SleepWallclock(1200)
            state('click%d' % (i + 1))
        w.Close()
        blue.synchro.SleepWallclock(400)
    safe(click_read)
    widthRead['clickRead'] = clickRead
    hoverRead = []
    def hover_read():
        b = [c for c in nc2.buttonCont.children if text(getattr(c, 'name', '')) == 'mail'][0]
        def parts(tag):
            ic = b.icon
            vis = []
            def walk(o, d=0):
                if d > 3:
                    return
                for c in list(getattr(o, 'children', None) or []) + list(getattr(o, 'background', None) or []):
                    vis.append([type(c).__name__, text(getattr(c, 'name', '')), safe(lambda: bool(c.display)), safe(lambda: round(c.opacity, 2)), safe(lambda: text(getattr(c, 'texturePath', None)))])
                    walk(c, d + 1)
            walk(b)
            hoverRead.append(dict(tag=tag, glow=safe(lambda: round(ic.glowBrightness, 3)), rgba=safe(lambda: [round(x, 3) for x in ic.GetRGBA()]), parts=vis))
        parts('idle')
        b.OnMouseEnter()
        blue.synchro.SleepWallclock(400)
        parts('hover')
        b.OnMouseDown(uiconst.MOUSELEFT)
        blue.synchro.SleepWallclock(300)
        parts('down')
        b.OnMouseUp(uiconst.MOUSELEFT)
        blue.synchro.SleepWallclock(300)
        parts('up')
        b.OnMouseExit()
        blue.synchro.SleepWallclock(600)
        parts('exit')
    import carbonui.const as uiconst
    safe(hover_read)
    widthRead['hoverRead'] = hoverRead
    def clock_read():
        cl = [c for c in nc2.mainCont.children if text(getattr(c, 'name', '')) == 'clockCont'][0]
        lbl = [None]
        def find(o, d=0):
            for c in list(getattr(o, 'children', None) or []):
                if text(getattr(c, 'name', '')) == 'clock_label':
                    lbl[0] = c
                find(c, d + 1)
        find(cl)
        l = lbl[0]
        widthRead['clock'] = dict(abs=safe(lambda: list(cl.GetAbsolute())), text=safe(lambda: text(l.text)), labelAbs=safe(lambda: list(l.GetAbsolute())), fontsize=safe(lambda: l.fontsize),
                                  rgba=safe(lambda: [round(x, 3) for x in l.GetRGBA()]), bold=safe(lambda: l.bold if hasattr(l, 'bold') else None),
                                  bg=safe(lambda: [[type(b).__name__, [round(x, 3) for x in b.GetRGBA()]] for b in (cl.background or [])]),
                                  fixedAbs=safe(lambda: list(nc2.fixedButtonCont.GetAbsolute())), desktop=safe(lambda: [uicore.desktop.width, uicore.desktop.height]))
    safe(clock_read)
    def loading_read():
        li = nc2.resourceLoadingIndicator
        parts = []
        for c in list(li.children) + list(getattr(li, 'background', None) or []):
            parts.append(dict(cls=type(c).__name__, name=text(getattr(c, 'name', '')), display=safe(lambda: bool(c.display)), opacity=safe(lambda: round(c.opacity, 3)),
                              rgba=safe(lambda: [round(x, 3) for x in c.GetRGBA()]), tex=safe(lambda: text(getattr(c, 'texturePath', None))), abs=safe(lambda: list(c.GetAbsolute()))))
        widthRead['loading'] = dict(abs=safe(lambda: list(li.GetAbsolute())), display=safe(lambda: bool(li.display)), enabled=safe(lambda: li.enabled), clip=safe(lambda: li.clipChildren), parts=parts,
                                    tip=safe(lambda: text(localization.GetByLabel('Tooltips/Neocom/ResourceLoadingIndicator'))))
    safe(loading_read)
    calc_place('calc64left')
    safe(lambda: nc2.SetAlignRight())
    blue.synchro.SleepWallclock(800)
    calc_place('calc64right')
    safe(lambda: nc2.SetAlignLeft())
    blue.synchro.SleepWallclock(800)
    safe(lambda: set_width(48))
    blue.synchro.SleepWallclock(1500)
    calc_place('calc48left')
    def overflow_read():
        set_width(72)
        blue.synchro.SleepWallclock(1800)
        ob = nc2.overflowBtn
        d = dict(width=nc2.width, buttonCont=list(nc2.buttonCont.GetAbsolute()), hidden=[text(c.name) for c in nc2.buttonCont.children if not c.display],
                 shown=len([c for c in nc2.buttonCont.children if c.display]), overflowBtn=safe(lambda: [list(ob.GetAbsolute()), ob.state, ob.height, ob.padBottom]),
                 icon=safe(lambda: [text(ob.icon.texturePath), list(ob.icon.GetAbsolute()), [round(x, 3) for x in ob.icon.GetRGBA()]]))
        safe(lambda: ob.ToggleNeocomPanel())
        blue.synchro.SleepWallclock(900)
        pn = getattr(ob, '_openNeocomPanel', None)
        d['panel'] = safe(lambda: dict(cls=type(pn).__name__, abs=list(pn.GetAbsolute()), rows=[[text(getattr(getattr(r, 'label', None), 'text', None)), list(r.GetAbsolute())] for r in pn.main.children]))
        def cp():
            pn.Close()
            if pn in neocom.currPanels:
                neocom.currPanels.remove(pn)
        safe(cp)
        set_width(48)
        blue.synchro.SleepWallclock(1500)
        d['after'] = dict(width=nc2.width, hidden=[text(c.name) for c in nc2.buttonCont.children if not c.display], overflowState=safe(lambda: nc2.overflowBtn.state))
        widthRead['overflow'] = d
    safe(overflow_read)
    widthRead['back'] = dict(width=safe(lambda: nc2.width), setting=safe(lambda: widthSetting.get()), buttons=btns())
    hideRead['resizeLine'] = safe(lambda: [list(nc2.resizeLine.GetAbsolute()), type(nc2.resizeLine).__name__])
    return dict(station=session.stationid, created=created, menu=out, panel=safe(lambda: type(panel).__name__), texts=texts, drawn=drawn, search=search, looks=looks, samples=samples, rowMenus=rowMenus, barMenus=barMenus, lightRead=lightRead, alignRead=alignRead, hideRead=hideRead, widthRead=widthRead, menuAfterGroups=menuAfterGroups, geometry=geometry, states=states, closes=closes, shownAt=t_show, hovered=hovered)

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
