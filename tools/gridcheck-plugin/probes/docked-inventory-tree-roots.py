"""The docked Inventory window's tree roots and the roles that choose them: the native pilot's session.corpid and corprole, the
inventorysvc role checks (HasCorpDeliveryRoles, HasCorpProjectManagerRoles), and inventorysvc.GetInvLocationTreeData's root
entries (class, invID, label, icon) as the window builds them; then, where a corporation deliveries root is among them, its
container's List (flagCorpDeliveries / flagCapsuleerDeliveries: count and the first items' typeIDs). Nothing is opened or
changed."""
import blue

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def measure():
    from eve.client.script.ui.services import inventorysvc
    svc = sm.GetService('inv')
    out = {'station': session.stationid, 'structure': session.structureid, 'corpid': session.corpid, 'corprole': str(session.corprole),
           'deliveryRoles': safe(lambda: bool(inventorysvc.HasCorpDeliveryRoles())), 'managerRoles': safe(lambda: bool(inventorysvc.HasCorpProjectManagerRoles()))}
    data = safe(lambda: svc.GetInvLocationTreeData())
    roots = []
    kids = data if isinstance(data, list) else safe(lambda: data.GetChildren())
    for d in (kids if isinstance(kids, list) else []):
        roots.append([type(d).__name__, str(safe(lambda: d.GetID()))[:60], str(safe(lambda: d.GetLabel()))[:40], str(safe(lambda: d.GetIcon()))[-50:]])
    out['roots'] = roots if roots else str(data)[:200]
    inv = sm.GetService('invCache')
    for key, container, flag in (('corpDeliveries', const.containerCorpMarket, const.flagCorpDeliveries), ('capsuleerDeliveries', const.containerCapsuleerDeliveries, const.flagCapsuleerDeliveries)):
        rows = safe(lambda: inv.GetInventory(container, session.corpid).List(flag))
        out[key] = [len(rows), [r.typeID for r in rows[:5]]] if isinstance(rows, list) else str(rows)[:120]
    return out

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
