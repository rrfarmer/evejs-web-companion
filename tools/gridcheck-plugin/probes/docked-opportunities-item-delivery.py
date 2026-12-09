"""Measure the live Opportunities item delivery prompt and select a destination."""
import blue
import uthread2
from jobboard.client.ui.claim_location_prompt import JobBoardClaimLocation
from jobboard.client.ui.job_board_window import JobBoardWindow
from jobboard.client.ui.pages.unclaimed_rewards_page import UnclaimedRewardsPage
from localization import GetByLabel


def wait_for(read, description):
    for _ in range(50):
        value = read()
        if value:
            return value
        blue.pyos.synchro.SleepWallclock(250)
    raise RuntimeError('Missing %s' % description)


def walk(node):
    yield node
    for child in getattr(node, 'children', ()):
        for nested in walk(child):
            yield nested


def find_reward(window, type_id):
    for page in window._content_container.children:
        if isinstance(page, UnclaimedRewardsPage):
            for row in page._job_cards.values():
                if row.job.has_claimable_rewards and any(reward.item_type_id == type_id for reward in row.job.claimable_rewards):
                    return row


def measure_claim(window, type_id, current, home, destination):
    row = wait_for(lambda: find_reward(window, type_id), 'earned item %s' % type_id)
    uthread2.start_tasklet(row.OnClaimButton)
    dialog = wait_for(JobBoardClaimLocation.GetIfOpen, 'claim location dialog')
    blue.pyos.synchro.SleepWallclock(200)
    button_labels = [GetByLabel('UI/RedeemWindow/RedeemToCurrentStation'), GetByLabel('UI/RedeemWindow/RedeemToHomeStation')]
    buttons = [node for node in walk(dialog) if getattr(node, 'label', None) in button_labels]
    if [node.label for node in buttons] != button_labels:
        raise RuntimeError('Expected two distinct destination buttons')
    answer = dict(typeID=type_id, title=unicode(dialog.GetCaption()), width=dialog.width,
                  buttons=[unicode(node.label) for node in buttons],
                  stations=[unicode(cfg.evelocations.Get(ident).name) for ident in (current, home)],
                  destination=destination)
    button = buttons[0 if destination == current else 1]
    button.OnClick()
    wait_for(lambda: not row.job.has_claimable_rewards, 'committed item redemption')
    return answer


def observe():
    current = session.stationid or session.structureid
    home = 60003760
    if session.charid != 140000006 or current not in (60012607, 1030000000001):
        raise RuntimeError('Start on a disposable native item reward fixture')
    window = JobBoardWindow.Open(page_id='unclaimed_rewards')
    try:
        return dict(pilot=session.charid, station=current,
                    current=measure_claim(window, 83679, current, home, current),
                    home=measure_claim(window, 83639, current, home, home))
    finally:
        dialog = JobBoardClaimLocation.GetIfOpen()
        if dialog:
            dialog.Close()
        window.Close()


result = observe()
