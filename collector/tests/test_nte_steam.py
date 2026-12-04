"""EVT-17: NTE covers from its own Steam announcements."""

import json
from datetime import datetime, timezone
from pathlib import Path

from gachacheck_collector import nte_steam

DATA = json.loads((Path(__file__).parent / "fixtures" / "nte" / "steam_events.json").read_text(encoding="utf-8"))
NOW = datetime(2026, 12, 4, 8, 0, tzinfo=timezone.utc)


def test_keeps_one_cover_per_event_post():
    assert nte_steam.covers(DATA, NOW) == [
        {"name": "Tycoon's Deck", "image_url": "https://clan.akamai.steamstatic.com/images/46134382/3818c182de48525a8f7dd7314dbd77fe085fa154.jpg"},
        {"name": "City Logistics", "image_url": "https://clan.akamai.steamstatic.com/images/46134382/1111111111111111111111111111111111111111.jpg"},
    ]


def test_skips_what_is_not_one_events_own_cover():
    names = {c["name"] for c in nte_steam.covers(DATA, NOW)}
    # a board (banner), a notice, a shop post, a broken picture name, another account, a post older than 90 days
    assert not names & {"Offline Equations", "Server Maintenance Notice: December 2", "Fishing Frenzy", "Someone Else's", "Old"}


def test_a_changed_feed_gives_nothing():
    assert nte_steam.covers({}, NOW) == []
    assert nte_steam.covers({"events": [{"event_name": "X Event", "rtime32_start_time": 1796369820, "jsondata": "not json",
                                         "announcement_body": {"clanid": "46134382"}}]}, NOW) == []
