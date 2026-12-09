"""Read the live Claim All tooltip before and after claiming one project reward."""
import blue
from carbonui import const as uiconst
from carbonui.primitives.container import Container
from jobboard.client.ui.job_board_window import JobBoardWindow
from jobboard.client.ui.pages.unclaimed_rewards_page import UnclaimedRewardsPage


def page_with_count(count):
    for _ in range(40):
        window = JobBoardWindow.GetIfOpen()
        if window:
            for page in window._content_container.children:
                if isinstance(page, UnclaimedRewardsPage) and page._cards_container:
                    if sum(bool(row.job.has_claimable_rewards) for row in page._job_cards.values()) == count:
                        blue.pyos.synchro.SleepWallclock(300)
                        return page
        blue.pyos.synchro.SleepWallclock(250)
    raise RuntimeError('Missing rewards page with %s claimable rows' % count)


def walk(node):
    yield node
    for child in getattr(node, 'children', ()):
        for descendant in walk(child):
            yield descendant


def texture(sprite):
    path = sprite.texturePath
    return unicode(path.resolve(sprite.width) if hasattr(path, 'resolve') else path)


def read(page, host):
    bar = page._filters_section
    panel = bar._claim_all_button.ConstructTooltipPanel(parent=host)
    try:
        blue.pyos.synchro.SleepWallclock(200)
        rows = []
        for node in walk(panel):
            children = getattr(node, 'children', ())
            icon = next((child for child in children if getattr(child, 'texturePath', None) and child.width == 16), None)
            label = next((child for child in children if getattr(child, 'text', None)), None)
            if icon and label:
                rows.append(dict(label=unicode(label.text), icon=texture(icon), iconSize=[icon.width, icon.height]))
        if len(rows) != 6:
            raise RuntimeError('Expected six tooltip cells, got %r' % rows)
        return dict(count=unicode(bar._label.text), label=unicode(bar._claim_all_button.label), rows=rows)
    finally:
        panel.Close()


def observe():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the disposable native Arnon mixed-reward fixture')
    host = Container(parent=uicore.layer.main, state=uiconst.UI_HIDDEN)
    try:
        JobBoardWindow.Open(page_id='unclaimed_rewards')
        page = page_with_count(6)
        mixed = read(page, host)
        project = next(row for row in page._job_cards.values() if row.job.title == '14734 Arnon NPCs')
        project.OnClaimButton()
        after_one = read(page_with_count(5), host)
        return dict(pilot=session.charid, station=session.stationid, mixed=mixed, afterOne=after_one)
    finally:
        host.Close()
        window = JobBoardWindow.GetIfOpen()
        if window:
            window.Close()


result = observe()
