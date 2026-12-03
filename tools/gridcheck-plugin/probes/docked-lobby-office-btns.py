"""The docked Station Services window's Offices tab buttons: the officesPanel tab selected (the saved stationsLobbyTabs tab read
first and selected again at the end), then the first two OfficeEntry rows' ButtonGroup buttons and InfoIcons and the panel's own
officesButtons Buttons (rent / unrent) read idle with their background lists, then the first entry's first button and the first
panel button read 0.5 s after OnMouseEnter and 0.5 s after OnMouseExit. Only mouse handlers run; nothing is clicked, applied or
rented."""
import blue

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def measure():
    from eve.client.script.ui.shared.dockedUI.lobbyWnd import LobbyWnd
    from eve.client.script.ui.shared.dockedUI.inventory import InventoryPanel
    wnd = None
    for _ in xrange(30):
        wnd = LobbyWnd.GetIfOpen()
        if wnd is not None and not wnd.destroyed:
            break
        blue.synchro.SleepWallclock(500)
    if wnd is None:
        return {'fixtureError': 'no lobby window'}
    wl, wt, ww, wh = wnd.GetAbsolute()
    def find_all(o, test, out, depth=0, limit=20):
        if depth > limit:
            return
        if test(o):
            out.append(o)
            return
        for c in (getattr(o, 'children', None) or []):
            find_all(c, test, out, depth + 1, limit)
    def read(o):
        rows = []
        def walk(x, d=0, bg=False):
            if d > 10 or len(rows) >= 45:
                return
            r = safe(lambda: x.GetAbsolute())
            rel = [r[0] - wl, r[1] - wt, r[2], r[3]] if isinstance(r, tuple) else r
            row = [d, ('bg:' if bg else '') + type(x).__name__, str(getattr(x, 'name', ''))[:24], rel, getattr(x, 'display', None)]
            if hasattr(x, 'texturePath'):
                row.append('x:' + str(safe(lambda: x.texturePath))[-48:])
            if hasattr(x, 'GetRGBA'):
                row.append('c:' + str(safe(lambda: [round(v, 3) for v in x.GetRGBA()])))
            t = getattr(x, 'text', None)
            if isinstance(t, basestring) and t.strip():
                row.append('t:' + t[:30].encode('utf-8'))
            fsz = getattr(x, 'fontsize', None)
            if fsz:
                row.append('f:' + str(fsz))
            row.append('o:' + str(safe(lambda: round(x.opacity, 3))))
            rows.append(row)
            for b in (getattr(x, 'background', None) or []):
                walk(b, d + 1, True)
            for c in (getattr(x, 'children', None) or []):
                walk(c, d + 1)
        walk(o)
        return rows
    from carbonui.control.button import Button
    from eve.client.script.ui.shared.dockedUI.officeEntry import OfficeEntry
    from eve.client.script.ui.control.infoIcon import InfoIcon
    saved_tab = safe(lambda: settings.user.ui.Get('stationsLobbyTabs', None))
    out = {'saved': str(saved_tab)}
    try:
        wnd._tabs.SelectByID('officesPanel')
        blue.synchro.SleepWallclock(2500)
        entries = []
        find_all(wnd, lambda o: isinstance(o, OfficeEntry) and getattr(o, 'display', True), entries, limit=20)
        out['entries'] = len(entries)
        targets = []
        for idx, entry in enumerate(entries[:2]):
            btns = []
            find_all(entry, lambda o: isinstance(o, Button), btns, limit=12)
            icons = []
            find_all(entry, lambda o: isinstance(o, InfoIcon), icons, limit=12)
            out['entry%d' % idx] = {'buttons': [read(b) for b in btns], 'info': [read(c) for c in icons]}
            if idx == 0 and btns:
                targets.append(('entryButton', btns[0]))
        panelBtns = []
        find_all(wnd, lambda o: isinstance(o, Button) and getattr(o, 'display', True) and not any(o is b for e in entries for b in [o] if False), panelBtns, limit=16)
        entryBtnIDs = set()
        for e in entries:
            got = []
            find_all(e, lambda o: isinstance(o, Button), got, limit=12)
            entryBtnIDs.update(id(x) for x in got)
        panelBtns = [b for b in panelBtns if id(b) not in entryBtnIDs and type(b).__name__ == 'Button']
        out['panelButtons'] = [read(b) for b in panelBtns[:3]]
        if panelBtns:
            targets.append(('panelButton', panelBtns[0]))
        for key, btn in targets:
            btn.OnMouseEnter()
            blue.synchro.SleepWallclock(500)
            out[key + 'Hover'] = read(btn)
            btn.OnMouseExit()
            blue.synchro.SleepWallclock(500)
    finally:
        if saved_tab and not str(saved_tab).startswith('error'):
            safe(lambda: wnd._tabs.SelectByID(saved_tab))
    saved = None
    return dict(station=session.stationid, rect=[wl, wt, ww, wh], saved=str(saved), tabs=out)

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
