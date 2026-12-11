"""Measure native sorting of the NPC standings breakdown for a corporation."""
from carbonui.control import scroll as scroll_module
from carbonui.primitives.container import Container
from eve.client.script.ui.shared.neocom.charsheet.standingsPanel.standingCompositionScroll import StandingCompositionScroll
from localization import GetByLabel
from utillib import KeyVal


def observe():
    if not session.stationid or not session.corpid >= 98000000:
        raise RuntimeError('Expected a docked player corporation member')
    live = sm.GetService('standing').GetStandingCompositions(1000030, session.corpid)
    key = 'scrollsortby_%s' % scroll_module.VERSION
    scroll_id = 'StandingCompositionScroll'
    saved = dict(settings.user.ui.Get(key, {}))
    clean = dict(saved)
    clean.pop(scroll_id, None)
    root = Container(parent=uicore.layer.main, width=640, height=360)
    rows = [KeyVal(ownerID=owner_id, standing=value) for owner_id, value in
            ((140000003, 0.75004), (140000001, -0.5), (1000043, 100.0),
             (140000004, 0.75003), (140000002, -0.5))]
    cases = []
    try:
        settings.user.ui.Set(key, clean)
        scroll = StandingCompositionScroll(parent=root)
        scroll.Update(rows, 1000030)

        def record(step):
            cases.append(dict(step=step, by=scroll.GetSortBy(), descending=bool(scroll.GetSortDirection()),
                              order=[node.composition.ownerID for node in scroll.GetNodes()]))

        record('default')
        for step, column in (('name', 'UI/Common/Name'), ('name-reversed', 'UI/Common/Name'),
                             ('standing', 'UI/Common/Standing'), ('standing-reversed', 'UI/Common/Standing'),
                             ('name-again', 'UI/Common/Name')):
            scroll.ChangeSortBy(GetByLabel(column))
            record(step)
        scroll.Close()
        scroll = StandingCompositionScroll(parent=root)
        scroll.Update(rows, 1000030)
        record('reopen')
        return dict(station=session.stationid, corporation=session.corpid, liveRows=len(live), cases=cases,
                    names=dict((str(row.ownerID), cfg.eveowners.Get(row.ownerID).name) for row in rows))
    finally:
        settings.user.ui.Set(key, saved)
        root.Close()


result = observe()
