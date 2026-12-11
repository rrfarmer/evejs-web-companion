"""Open Industry through the native Show Info action on abstract reward links."""
import blue
import industry
import localization
import re
from eve.client.script.ui.shared.industry.industryWnd import Industry
from eve.client.script.ui.shared.info.infosvc import DATA_BUTTONS
from eve.client.script.ui.station.agents.agentDialogueUtil import _IconWrap
from evelink.client.handlers.show_info.parse import parse_show_info_url


def observe():
    if not session.stationid or Industry.GetIfOpen():
        raise RuntimeError('Expected a docked pilot and a closed Industry window')
    key = 'IndustryCurrentActivityID'
    saved = settings.user.ui.Get(key, None)
    label = localization.GetByLabel('UI/Industry/ViewInIndustry')
    cases = []
    try:
        settings.user.ui.Set(key, industry.MANUFACTURING)
        for step, spec in (
            ('copy', dict(copy=1, licensedProductionRunsRemaining=5, materialLevel=7, productivityLevel=12)),
            ('same-type-copy', dict(copy=1, licensedProductionRunsRemaining=8, materialLevel=9, productivityLevel=16)),
            ('original', dict(copy=0, licensedProductionRunsRemaining=-1, materialLevel=3, productivityLevel=4)),
            ('zero-run-copy', dict(licensedProductionRunsRemaining=0)),
            ('fresh-original', dict(copy=0, licensedProductionRunsRemaining=-1, materialLevel=3, productivityLevel=4)),
            ('fresh-zero-copy', dict(licensedProductionRunsRemaining=0))):
            if step.startswith('fresh-'):
                Industry.GetIfOpen().Close()
            url = re.search(r'href=([^>]+)', _IconWrap(687, {'blueprintInfo': spec})).group(1)
            parsed = parse_show_info_url(url)
            info = sm.GetService('info').ShowInfo(parsed.type_id, parsed.item_id, new=1, abstractinfo=parsed.abstract_info)
            try:
                for _ in xrange(100):
                    actions = getattr(info.info_content, 'data', {}).get(DATA_BUTTONS, ())
                    action = next((button for button in actions if button[0] == label), None)
                    if action:
                        break
                    blue.synchro.SleepWallclock(50)
                else:
                    raise RuntimeError('Show Info action did not load')
                action[1](*action[2])
                blue.synchro.SleepWallclock(800)
                for _ in xrange(100):
                    wnd = Industry.GetIfOpen()
                    if wnd and wnd.jobData and not wnd.pendingBlueprint and wnd.currView.blueprintCenter.jobData is wnd.jobData:
                        break
                    blue.synchro.SleepWallclock(50)
                else:
                    raise RuntimeError('Industry preview did not settle on %s' % step)
                job = wnd.jobData
                bp = job.blueprint
                center = wnd.currView.blueprintCenter
                modifiers = [(str(row.reference), row.amount) for row in job.input_modifiers
                             if isinstance(row, industry.TimeModifier) and row.activity in (None, job.activityID)]
                cases.append(dict(step=step, typeID=bp.blueprintTypeID, itemID=bp.blueprintID, original=bp.original,
                                  runs=bp.runsRemaining, material=bp.materialEfficiency, time=bp.timeEfficiency,
                                  remaining=job.GetRunsRemainingLabel(), caption=job.GetRunsRemainingCaption(),
                                  remainingVisible=bool(center.runsRemainingCont.display),
                                  activity=job.activityID, maxRuns=job.maxRuns, baseTime=job.activity.time,
                                  timeModifiers=modifiers,
                                  installed=job.IsInstalled()))
            finally:
                info.Close()
    finally:
        wnd = Industry.GetIfOpen()
        if wnd:
            wnd.Close()
        settings.user.ui.Set(key, saved)
    return dict(station=session.stationid, cases=cases)


result = observe()
