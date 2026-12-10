"""Read the personal Loyalty Points overview's scroll sorting and persistence."""
from carbonui.control.scroll import VERSION
from eve.client.script.ui.shared.neocom.wallet.panels.personal.lpPanel import LPBalancePanel


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    key = 'scrollsortby_%s' % VERSION
    scroll_id = 'walletLoyaltyPointScroll2'
    before = dict(settings.user.ui.Get(key, {}))
    clean = dict(before)
    clean.pop(scroll_id, None)
    balances = [(1000283, 200), (1000284, 20), (1000285, 1000), (1000286, 200), (1000043, 0)]
    panel = None
    states = []
    try:
        settings.user.ui.Set(key, clean)
        panel = LPBalancePanel()
        panel.GetMyLoyaltyPointsData = lambda: balances
        panel.PopulateFactionCombo()
        panel.PopulateScroll()
        scroll = panel.scroll
        headers = scroll.GetColumns()

        def read(step):
            states.append(dict(step=step, column=headers.index(scroll.GetSortBy()), reverse=bool(scroll.GetSortDirection()),
                               order=[node.corpID for node in scroll.GetNodes()]))

        read('initial')
        for step, index in [('points', 1), ('pointsAgain', 1), ('store', 2), ('storeAgain', 2), ('issuer', 0)]:
            scroll.ChangeSortBy(headers[index])
            read(step)
        scroll.ChangeSortBy(headers[1])
        scroll.ChangeSortBy(headers[1])
        panel.PopulateScroll()
        read('reload')
        return dict(station=session.stationid, headers=headers, states=states,
                    sortValues=[(node.corpID, node.sortValues) for node in scroll.GetNodes()])
    finally:
        if panel:
            panel.Close()
        settings.user.ui.Set(key, before)


result = observe()
