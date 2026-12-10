"""Read Buy All's market-access calls in Jita with ordinary and projected warzone state."""
from eve.client.script.ui.shared.dockedUI.lobbyWnd import LobbyWnd
from eve.client.script.ui.shared.market import buyMultiFromBase
from shipfitting.multiBuyUtil import BuyMultipleTypesWithQty


def observe():
    lobby = LobbyWnd.GetIfOpen()
    if not session.stationid or lobby is None or buyMultiFromBase.MultiBuy.GetIfOpen():
        raise RuntimeError('Expected a docked pilot with the lobby open and Multi Buy closed')
    warzone = sm.GetService('fwWarzoneSvc')
    original = buyMultiFromBase.MultiBuy
    calls = []
    steps = []
    target = dict(mode='ordinary')

    class Cart(object):
        @classmethod
        def GetIfOpen(cls):
            return None

        def __init__(self, wantToBuy, fitting=None):
            calls.append(('cart', sorted(wantToBuy.items())))

        def Maximize(self):
            pass

    def check(service):
        calls.append(('service', service))
        if target['mode'] == 'denied':
            raise RuntimeError('Projected market denial')

    try:
        buyer_system = session.solarsystemid2
        live = warzone.IsWarzoneSolarSystem(buyer_system)
        lobby.CheckCanAccessService = check
        buyMultiFromBase.MultiBuy = Cart
        for case in ('ordinary', 'allowed', 'denied'):
            target['mode'] = case
            if case != 'ordinary':
                warzone.IsWarzoneSolarSystem = lambda _: True
            del calls[:]
            error = None
            try:
                BuyMultipleTypesWithQty({34: 18})
            except RuntimeError as cause:
                error = str(cause)
            steps.append(dict(mode=case, calls=list(calls), error=error))
        return dict(station=session.stationid, system=buyer_system, warzone=live, steps=steps)
    finally:
        if 'IsWarzoneSolarSystem' in warzone.__dict__:
            del warzone.IsWarzoneSolarSystem
        del lobby.CheckCanAccessService
        buyMultiFromBase.MultiBuy = original


result = observe()