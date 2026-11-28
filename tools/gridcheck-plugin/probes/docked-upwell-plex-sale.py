"""Observe the installed PLEX sale routing and Upwell market access check."""
from eve.client.script.ui.shared.inventory import plexVault
from eve.client.script.ui.shared.market import quote, sellMulti
from utillib import KeyVal

if not session.stationid:
    raise RuntimeError('Run from a docked NPC station')

structure_id = 1030000000004
station_id = session.stationid
items = []
withdrawals = []
access_reads = []
permission = [False]

def can_access(location, service):
    access_reads.append([location, service])
    return permission[0]

def withdraw(*args):
    withdrawals.append(list(args))
    return 'upwell-plex-probe'

class LoadingWheel(object):
    def __init__(self, **kwargs):
        pass

    def Show(self):
        pass

    def Hide(self):
        pass

controller = plexVault.PlexVaultController()
controller._GetFakePlexItem = lambda: KeyVal(typeID=44992, itemID=None, quantity=6)
manager = KeyVal(WithdrawPlexFromVault=withdraw)
services = KeyVal(GetService=lambda name: KeyVal(GetInventoryMgr=lambda: manager) if name == 'invCache'
                  else KeyVal(CharacterHasService=can_access))
patches = [(plexVault, 'session', KeyVal(stationid=None, structureid=structure_id)),
           (plexVault, 'SellItems', lambda records: items.extend(records)),
           (quote, 'sm', services), (sellMulti, 'sm', services),
           (sellMulti, 'session', KeyVal(stationid=None, structureid=structure_id, userid=session.userid)),
           (sellMulti, 'LoadingWheel', LoadingWheel),
           (sellMulti, 'PlexWithdrawalListener',
            lambda *args: KeyVal(received_event=True, received_item_id=8765432))]
missing = object()
originals = [(module, key, vars(module).get(key, missing)) for module, key, value in patches]
try:
    for module, key, value in patches:
        setattr(module, key, value)
    access = quote.MarketUtils.HasAccessToMarketAtLocation
    npc = access(station_id)
    denied = access(structure_id)
    permission[0] = True
    allowed = access(structure_id)
    controller.SellPlex()
    item = items[0]
    row = KeyVal(typeID=item.typeID, itemID=None, item=item, GetQtyToSell=lambda: 2)
    sellMulti.SellItems.CheckAndHandlePlexVaultItem.im_func(KeyVal(mainCont=None), row)
    result = dict(station=station_id, structure=structure_id, npc=npc, denied=denied, allowed=allowed,
                  access_reads=access_reads, sell_row=[item.locationID, item.flagID, item.quantity],
                  withdrawals=withdrawals, item_id=row.itemID)
finally:
    for module, key, original in originals:
        if original is missing:
            delattr(module, key)
        else:
            setattr(module, key, original)
