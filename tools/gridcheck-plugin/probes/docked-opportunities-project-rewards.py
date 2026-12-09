"""Observe and claim disposable corporation and freelance rewards through the native Opportunities window."""
import blue
from jobboard.client import get_job_board_service
from jobboard.client.ui.job_board_window import JobBoardWindow
from jobboard.client.ui.pages.unclaimed_rewards_page import UnclaimedRewardsPage


def page_with_count(count):
    for _ in range(48):
        window = JobBoardWindow.GetIfOpen()
        if window:
            for page in window._content_container.children:
                if isinstance(page, UnclaimedRewardsPage) and page._cards_container:
                    if sum(bool(row.job.has_claimable_rewards) for row in page._job_cards.values()) == count:
                        blue.pyos.synchro.SleepWallclock(300)
                        return page
        blue.pyos.synchro.SleepWallclock(250)
    raise RuntimeError('Missing rewards page with %s claimable rows' % count)


def path(icon):
    texture = icon.texturePath
    return unicode(texture.resolve(icon.width) if hasattr(texture, 'resolve') else texture)


def measure(page):
    bar = page._filters_section
    rows = sorted(page._job_cards.values(), key=lambda row: row.absoluteTop)
    return dict(count=unicode(bar._label.text), barHeight=bar.GetAbsolute()[3],
                claimAll=bool(bar._claim_all_button.display), claimAllLabel=unicode(bar._claim_all_button.label),
                rows=[dict(title=unicode(row.job.title), system=row.job.solar_system_id, gauge=bool(getattr(row, '_gauge', None)),
                           kind=type(row).__name__, height=row.GetAbsolute()[3],
                           rewards=[dict(label=unicode(text.text), icon=path(icon)) for icon, text in zip(row.reward_icons, row.reward_labels)],
                           button=unicode(row._claim_button.label), claimable=bool(row.job.has_claimable_rewards)) for row in rows])


def observe():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the disposable native Arnon reward fixture')
    service = get_job_board_service()
    try:
        JobBoardWindow.Open(page_id='unclaimed_rewards')
        page = page_with_count(3)
        initial = measure(page)
        first = min(page._job_cards.values(), key=lambda row: row.absoluteTop)
        title = unicode(first.job.title)
        if title != '14734 Arnon NPCs':
            raise RuntimeError('Expected Arnon corporation project first, got %s' % title)
        first.OnClaimButton()
        after_one = measure(page_with_count(2))
        page._filters_section._claim_all_button.OnClick()
        after_all = measure(page_with_count(0))
        JobBoardWindow.GetIfOpen().Close()
        JobBoardWindow.Open(page_id='unclaimed_rewards')
        reopened = measure(page_with_count(0))
        return dict(pilot=session.charid, station=session.stationid, first=title,
                    initial=initial, afterOne=after_one, afterAll=after_all, reopened=reopened)
    finally:
        window = JobBoardWindow.GetIfOpen()
        if window:
            window.Close()


result = observe()
