"""Read native Kill Report location traces from a docked client."""
import re
from eve.client.script.ui.shared.killReport import KillReportWnd


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    ids = (30000142, 30002813, 32000001, 34000001, 36000001)
    traces = []
    for system in ids:
        markup = KillReportWnd.GetLocation.im_func(None, system)
        traces.append(dict(system=system, markup=markup,
                           links=re.findall(r'showinfo:(\d+)//(\d+)', markup),
                           text=re.sub(r'<[^>]+>', '', markup).replace('&lt;', '<')))
    return dict(station=session.stationid, traces=traces)


result = observe()