"""Read each installed Pointer Window catalog group's labels and element names for a docked pilot."""
svc = sm.GetService('helpPointer')
sources = [
    ('neocom', 'GetNeocomPointersByElementName'),
    ('selectedItem', 'GetActionLabelPathsByElementName'),
    ('uiElements', 'GetHighlightByElementName'),
    ('agency', 'GetAgencyLabelByElementName'),
    ('stationServices', 'GetStationServiceTextByElementName'),
    ('skillPlans', 'GetSkillPlansByElementName'),
    ('map', 'GetMapPointersByName'),
    ('moduleSlots', 'GetModuleSlotPointersByElementName'),
]
groups = {}
for key, method in sources:
    try:
        pointers = getattr(svc, method)()
    except Exception as error:
        groups[key] = {'error': '%s: %s' % (type(error).__name__, error)}
        continue
    rows = []
    for name, obj in pointers.iteritems():
        label = getattr(obj, 'label', None)
        try:
            label = label if isinstance(label, basestring) else obj.GetLabel()
        except Exception:
            pass
        has_module = None
        if key == 'moduleSlots':
            try:
                has_module = bool(obj.HasModule())
            except Exception:
                has_module = None
        rows.append([str(name), unicode(label) if label is not None else None, has_module])
    rows.sort(key=lambda row: row[1] or '')
    groups[key] = {'count': len(rows), 'rows': rows}
result = dict(station=session.stationid, structure=session.structureid, groups=groups)
