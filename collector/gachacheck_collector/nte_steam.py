"""NTE event covers from NTE's own Steam announcements (EVT-17).

NTE's publisher posts one Steam announcement per event ("Tycoon's Deck" Limited-Time Event, City Logistics
Limited-Time Event, ...), each with its own cover picture. This reads the recent ones and returns
[{name, image_url}] for the ingest payload's "art" list; the database gives each cover to the NTE catalog
event with the same name. Only a link is kept: browsers load the picture from Steam's image server.

The list comes from the Steam store's events feed (the one the store's own news pages use). It isn't a
documented API, so anything unexpected is skipped quietly and NTE events keep their motif.
"""

from __future__ import annotations

import json
import re
from datetime import datetime, timedelta, timezone

import httpx

from .nte import USER_AGENT, name_of

APP_ID = 4508340
CLAN_ID = "46134382"  # the NTE publisher's Steam account; only its pictures are used
EVENTS_URL = f"https://store.steampowered.com/events/ajaxgetadjacentpartnerevents/?appid={APP_ID}&count_before=0&count_after=40&lang_list=0"
ART_BASE = f"https://clan.akamai.steamstatic.com/images/{CLAN_ID}/"
PICTURE = re.compile(r"[0-9a-f]{40}\.(?:jpg|png)")
# Only posts about one event: '"Tycoon's Deck" Limited-Time Event', 'City Logistics Limited-Time Event'
EVENT_TITLE = re.compile(r"\b(?:Limited-Time|Login|Web)?\s*Event\s*$", re.I)
NOT_AN_EVENT = re.compile(r"\b(?:Notice|Maintenance|Shop|Steam|Soundtrack|Stream|Special Program|Fan Creation|Survey)\b", re.I)
RECENT = timedelta(days=90)


def covers(data: dict, now: datetime) -> list[dict]:
    """[{name, image_url}] from the events feed, newest post first, one per name."""
    found: dict[str, dict] = {}
    events = data.get("events") if isinstance(data, dict) else None
    for ev in sorted(events or [], key=lambda e: e.get("rtime32_start_time") or 0, reverse=True):
        title = str(ev.get("event_name") or "").strip()
        if not title or not EVENT_TITLE.search(title) or NOT_AN_EVENT.search(title):
            continue
        posted = ev.get("rtime32_start_time")
        if not isinstance(posted, int) or now - datetime.fromtimestamp(posted, timezone.utc) > RECENT:
            continue
        body = ev.get("announcement_body") or {}
        if str(body.get("clanid")) != CLAN_ID:
            continue
        try:
            pictures = json.loads(ev.get("jsondata") or "{}").get("localized_capsule_image") or []
        except (ValueError, AttributeError):
            continue
        picture = pictures[0] if pictures else None  # [0] is English
        if not isinstance(picture, str) or not PICTURE.fullmatch(picture):
            continue
        name, _ = name_of(title)
        key = name.lower()
        if name and key not in found:
            found[key] = {"name": name, "image_url": ART_BASE + picture}
    return list(found.values())


def collect(client: httpx.Client | None = None, now: datetime | None = None) -> list[dict]:
    client = client or httpx.Client(timeout=30.0, headers={"User-Agent": USER_AGENT}, follow_redirects=True)
    now = now or datetime.now(timezone.utc)
    reply = client.get(EVENTS_URL)
    reply.raise_for_status()
    return covers(reply.json(), now)
