"""The docked Station Services window's Hangars ship cards (itemShip.ShipItemCard) idle and hovered: the Hangars tab selected
(_tabs.SelectByID - the saved settings.user.ui stationsLobbyTabs tab is read first and selected again at the end), then for the
first two cards their parts (the card mask frame, background_frame, indicator, factionIcon, hoverIcon and its icon, hoverBg, the
packaged label, the selection frame) read idle, after OnMouseEnter (0.6 s) and after OnMouseExit (0.6 s): place relative to the
window, texture, colour and opacity. Only the cards' mouse handlers run; nothing is clicked or changed."""
import blue

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def measure():
    from eve.client.script.ui.shared.dockedUI.lobbyWnd import LobbyWnd
    from eve.client.script.ui.shared.itemShip import ShipItemCard
    wnd = None
    for _ in xrange(30):
        wnd = LobbyWnd.GetIfOpen()
        if wnd is not None and not wnd.destroyed:
            break
        blue.synchro.SleepWallclock(500)
    if wnd is None:
        return {'fixtureError': 'no lobby window'}
    wl, wt, ww, wh = wnd.GetAbsolute()
    def part(o):
        if o is None:
            return None
        r = safe(lambda: o.GetAbsolute())
        out = {'cls': type(o).__name__, 'name': str(getattr(o, 'name', ''))[:30], 'display': getattr(o, 'display', None)}
        out['rect'] = [r[0] - wl, r[1] - wt, r[2], r[3]] if isinstance(r, tuple) else r
        if hasattr(o, 'texturePath'):
            out['tex'] = str(safe(lambda: o.texturePath))[-60:]
        if hasattr(o, 'GetRGBA'):
            out['rgba'] = safe(lambda: [round(x, 3) for x in o.GetRGBA()])
        out['opacity'] = safe(lambda: round(o.opacity, 3))
        return out
    def card_parts(card):
        d = {}
        d['card'] = part(card)
        d['state'] = str(getattr(card, 'card_state', None))
        for c in (card.background or []) if hasattr(card, 'background') else []:
            d.setdefault('bg', []).append(part(c))
        for key in ('backgroundFrame', 'cardIndicator', 'factionIcon', 'hoverIcon', 'hoverBg', 'packagedLabel', 'tagContainer'):
            d[key] = part(getattr(card, key, None))
        icon = getattr(getattr(card, 'hoverIcon', None), 'icon', None)
        d['hoverIcon.icon'] = part(icon)
        sel = getattr(card, '_selection_frame', None)
        d['selection'] = part(sel)
        d['selection.outer'] = part(getattr(sel, '_outer_frame', None)) if sel is not None else None
        return d
    cards = []
    def find(o, depth=0):
        if depth > 25 or len(cards) >= 2:
            return
        if isinstance(o, ShipItemCard):
            cards.append(o)
            return
        for c in (getattr(o, 'children', None) or []):
            find(c, depth + 1)
    saved = safe(lambda: settings.user.ui.Get('stationsLobbyTabs', None))
    out = []
    try:
        wnd._tabs.SelectByID('inventoryPanel')
        blue.synchro.SleepWallclock(2500)
        find(wnd)
        for card in cards:
            row = {'idle': card_parts(card)}
            card.OnMouseEnter()
            blue.synchro.SleepWallclock(600)
            row['hover'] = card_parts(card)
            card.OnMouseExit()
            blue.synchro.SleepWallclock(600)
            row['exit'] = card_parts(card)
            out.append(row)
    finally:
        if saved and not str(saved).startswith('error'):
            safe(lambda: wnd._tabs.SelectByID(saved))
    return dict(station=session.stationid, rect=[wl, wt, ww, wh], cards=out, saved=str(saved))

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
