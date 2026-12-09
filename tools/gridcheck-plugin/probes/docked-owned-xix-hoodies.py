"""Read XIX hoodie choices under the native ordinary-player ownership rules."""
from types import FunctionType

import evetypes


def measure():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the disposable Arnon wardrobe fixture')
    service = sm.GetService('character')
    method = service.GetAvailableTypesByCategory.__func__
    ordinary = FunctionType(method.func_code, dict(method.func_globals, ROLE_CONTENT=0),
                            method.func_name, method.func_defaults, method.func_closure)
    cc = sm.GetService('cc')
    cc.ClearMyAvailabelTypeIDs()
    owned = cc.GetMyApparel()
    rows = dict((row.paperdollResourceID, row) for row in cfg.paperdollResources
                if row.resPath.lower().startswith(('outer/hoodie_f01/', 'outer/hoodie_m01/')))
    samples = []
    for gender in ('female', 'male'):
        choices = ordinary(service, 'outer', gender, 8)
        samples.append(dict(gender=gender, eligible=sorted(
            (dict(resource=resource, typeID=type_id, name=evetypes.GetName(type_id),
                  path=rows[resource].resPath.lower())
             for resource, _, type_id in choices if resource in rows), key=lambda row: row['resource'])))
    return dict(pilot=session.charid, station=session.stationid, owned=sorted(owned), samples=samples)


result = measure()
