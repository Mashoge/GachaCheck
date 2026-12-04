"""Covers kept on GachaCheck's own ImageKit, for events the publisher posted no cover for.

The pictures are the publisher's released event art, uploaded by hand to one folder per game and
named after the event: Covers/wuwa/lollo-campaign-groundwork.jpg. The collector never lists the
folder (that would need ImageKit's private key); it asks for each event's file by name and keeps
the ones that exist. The card still credits the publisher, and a cover comes down on request.
"""

from __future__ import annotations

import os

import httpx

from .wuwa import USER_AGENT, slug

BASE = os.environ.get("COVERS_BASE", "https://ik.imagekit.io/wyokynuaq4/Covers").rstrip("/")
EXTENSIONS = ("jpg", "png", "webp")
EVENT_KINDS = {"event", "web_event"}
MAX_NAMES = 40


def event_names(payload: dict) -> list[str]:
    """Each event name in the payload once, in the order it appears."""
    names, seen = [], set()
    for article in payload.get("articles", []):
        for o in article.get("observations", []):
            name = str(o.get("name") or "").strip()
            if o.get("kind") in EVENT_KINDS and name and slug(name) and slug(name) not in seen:
                seen.add(slug(name))
                names.append(name)
    return names[:MAX_NAMES]


def find(game: str, names: list[str], client: httpx.Client | None = None) -> list[dict]:
    """[{name, image_url}] for the names that have a cover in the game's folder."""
    own_client = client is None
    client = client or httpx.Client(timeout=15.0, headers={"User-Agent": USER_AGENT})
    try:
        found = []
        for name in names:
            for ext in EXTENSIONS:
                url = f"{BASE}/{game}/{slug(name)}.{ext}"
                reply = client.head(url)
                if reply.status_code == 200 and reply.headers.get("content-type", "").startswith("image/"):
                    found.append({"name": name, "image_url": url})
                    break
        return found
    finally:
        if own_client:
            client.close()
