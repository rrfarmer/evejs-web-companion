"""Capture native mission blueprint reward URLs and resolved Show Info data."""
import re
import localization
from eve.client.script.ui.station.agents.agentDialogueUtil import _IconWrap
from evelink.client.handlers.show_info.parse import parse_show_info_url


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    cases = []
    for name, info in (('copy', dict(copy=1, licensedProductionRunsRemaining=5, materialLevel=7, productivityLevel=12)),
                       ('original', dict(copy=0, licensedProductionRunsRemaining=-1, materialLevel=3, productivityLevel=4)),
                       ('default-copy', dict(licensedProductionRunsRemaining=0))):
        icon = _IconWrap(687, {'blueprintInfo': info})
        url = re.search(r'href=([^>]+)', icon).group(1)
        parsed = parse_show_info_url(url)
        state = parsed.abstract_info
        data = sm.GetService('blueprintSvc').GetBlueprintTypeCopy(parsed.type_id, original=not state.isCopy,
            runsRemaining=state.runs, materialEfficiency=state.materialLevel, timeEfficiency=state.productivityLevel)
        if data.original:
            caption = localization.GetByLabel('UI/Industry/OriginalInfiniteRuns')
        elif data.runsRemaining > 0:
            caption = localization.GetByLabel('UI/Industry/CopyRunsRemaining', runsRemaining=data.runsRemaining)
        else:
            caption = localization.GetByLabel('UI/Industry/Copy')
        cases.append(dict(step=name, url=url, typeID=parsed.type_id, itemID=parsed.item_id,
                          previewCopy='iscopy=1' in icon, copy=not data.original, runs=data.runsRemaining,
                          material=data.materialEfficiency, time=data.timeEfficiency, caption=caption))
    return dict(station=session.stationid, cases=cases)


result = observe()
