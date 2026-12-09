"""Read the locked AIR rewards section and open the native Omega upsell."""
import blue
from eve.client.script.ui.omega.upsell.omegaUpsellWindow import OmegaUpsellWindow
from jobboard.client.ui.job_board_window import JobBoardWindow
from jobboard.client.ui.pages.unclaimed_rewards_page import (
    OmegaRestrictedRewardListEntry,
    OmegaRestrictedRewards,
    UnclaimedRewardsPage,
)
from localization import GetByLabel
from omega.client.clone_grade_svc import get_clone_grade_svc


def walk(node):
    yield node
    for child in getattr(node, 'children', ()):
        for item in walk(child):
            yield item


def wait_for(read, description):
    for _ in range(50):
        value = read()
        if value:
            return value
        blue.pyos.synchro.SleepWallclock(200)
    raise RuntimeError('Missing %s' % description)


def locked_section(window):
    page = next((node for node in window._content_container.children if isinstance(node, UnclaimedRewardsPage)), None)
    if page:
        for node in walk(page):
            if isinstance(node, OmegaRestrictedRewards) and any(isinstance(child, OmegaRestrictedRewardListEntry) for child in node.children):
                return page, node


def read_texture(sprite):
    path = sprite.texturePath
    return unicode(path.resolve(sprite.width) if hasattr(path, 'resolve') else path)


def observe():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the disposable native Arnon reward fixture')
    if get_clone_grade_svc().is_omega_with_grace_period():
        raise RuntimeError('The disposable pilot must be Alpha')
    window = JobBoardWindow.Open(page_id='unclaimed_rewards')
    try:
        page, section = wait_for(lambda: locked_section(window), 'locked rewards')
        blue.pyos.synchro.SleepWallclock(300)
        rows = [node for node in section.children if isinstance(node, OmegaRestrictedRewardListEntry)]
        header = GetByLabel('UI/Achievements/Window/Rewards/OmegaLockedRewardsCount', amount=len(rows))
        heading = next(node for node in walk(section) if getattr(node, 'text', None) == header)
        upgrade_label = GetByLabel('UI/CloneState/UpgradeToClaim')
        button = next(node for node in walk(section) if getattr(node, 'label', None) == upgrade_label)
        inventory = []
        for row in rows:
            job = row.job
            inventory.append(dict(title=unicode(job.title), target=job.desired_progress, height=row.height,
                                  accent=[int(round(value * 255)) for value in row.left_line_rgb],
                                  hasClaim=bool(getattr(row, '_claim_button', None)),
                                  rewards=[dict(label=unicode(label.text), icon=read_texture(icon), size=[icon.width, icon.height])
                                           for label, icon in zip(row.reward_labels, row.reward_icons)]))
        section._on_omega_button()
        upsell = wait_for(OmegaUpsellWindow.GetIfOpen, 'Omega upgrade window')
        return dict(pilot=session.charid, station=session.stationid, count=unicode(page._filters_section._label.text),
                    heading=unicode(heading.text), headerHeight=button.parent.height, upgrade=unicode(button.label),
                    upsell=unicode(upsell.GetCaption()), rows=inventory)
    finally:
        upsell = OmegaUpsellWindow.GetIfOpen()
        if upsell:
            upsell.Close()
        window.Close()


result = observe()
