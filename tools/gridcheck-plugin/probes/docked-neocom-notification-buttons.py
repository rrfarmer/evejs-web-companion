"""The Neocom's notification-type buttons (BtnDataNodeNotification: login rewards, redeem items, event rewards, the
inventory's unseen items) as the client has them: each registered fixed-button extension - its class, its button data
class, whether it is visible and its count -, the fixed area's buttons (class, btnType, id, label, count, highlight,
indicator), the redeem service's unseen token count and the season service's claimable rewards. The Neocom is created
first where the client has none (CreateNeocom). Nothing is opened, claimed or changed."""
import blue

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def text(v):
    if v is None:
        return None
    try:
        return unicode(v)[:160].encode('utf-8')
    except Exception:
        return str(v)[:160]

def measure():
    neocom = sm.GetService('neocom')
    if getattr(neocom, 'neocomContainer', None) is None:
        neocom.CreateNeocom()
        blue.synchro.SleepWallclock(2000)
    nc = neocom.neocomContainer
    exts = []
    for e in getattr(neocom, '_fixedButtonExtensions', []) or []:
        exts.append(dict(cls=type(e).__name__, dataCls=safe(lambda: getattr(e, 'button_data_class', None).__name__), visible=safe(lambda: e.is_visible()),
                         count=safe(lambda: e.get_badge_count()) if hasattr(e, 'get_badge_count') else None))
    fixed = []
    root = getattr(neocom, 'fixedButtonDataRoot', None)
    for d in (safe(lambda: list(root.children)) if root else []) or []:
        fixed.append(dict(cls=type(d).__name__, btnType=getattr(d, 'btnType', None), id=text(getattr(d, 'id', None)), label=text(getattr(d, 'label', None)),
                          cmd=text(getattr(d, 'cmdName', None)), count=safe(lambda: d.GetItemCount()), highlight=safe(lambda: d.highlightState),
                          hint=safe(lambda: text(d.GetBlinkHint()))))
    btns = []
    cont = getattr(nc, 'fixedButtonCont', None)
    for b in (safe(lambda: list(cont.children)) if cont else []) or []:
        btns.append(dict(cls=type(b).__name__, name=text(getattr(b, 'name', None)), rect=safe(lambda: list(b.GetAbsolute())),
                         line=safe(lambda: [list(b.buttonIndicator.line.GetAbsolute()), [round(x, 3) for x in b.buttonIndicator.line.GetRGBA()]])))
    return dict(station=session.stationid, extensions=exts, fixedData=fixed, fixedButtons=btns,
                redeemUnseen=safe(lambda: sm.GetService('redeem').GetUnseenTokensCount()),
                eventClaimable=safe(lambda: sm.GetService('seasonService').get_claimable_rewards_count()),
                inventoryUnseen=safe(lambda: neocom.GetUnseenInventoryItemsCount()))

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
