"""Command line.

  python -m gachacheck_collector wuwa --print     fetch and parse, print the payload, send nothing
  python -m gachacheck_collector wuwa --dry-run   send to the ingest function as a dry run (saves nothing)
  python -m gachacheck_collector wuwa             send for real

Sending needs two environment variables: INGEST_URL and INGEST_SECRET.
"""

from __future__ import annotations

import argparse
import json
import os
import sys

from . import nte, nte_steam, own_covers, wuwa
from .ingest import IngestError, report_run, send
from .models import build_payload

ADAPTERS = {"wuwa": wuwa, "nte": nte}
ART = {"wuwa": wuwa.collect_art, "nte": nte_steam.collect}


def main(argv: list[str] | None = None) -> int:
    # Always write UTF-8. On Windows, piped output otherwise falls back to cp1252, which has no
    # characters like 「 or ✦ that the official pages use, and printing would crash.
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(prog="gachacheck_collector", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("game", choices=sorted(ADAPTERS))
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--print", action="store_true", dest="print_only", help="print the payload and send nothing")
    mode.add_argument("--dry-run", action="store_true", help="send as a dry run; nothing is saved")
    args = parser.parse_args(argv)

    adapter = ADAPTERS[args.game]
    url, secret = os.environ.get("INGEST_URL"), os.environ.get("INGEST_SECRET")

    def finish(code: int, found: int | None, note: str | None = None) -> int:
        # G2-7: every real run is reported, so GachaCheck can tell when the collector stops or breaks
        if url and secret and not args.print_only and not args.dry_run:
            if not report_run(url, secret, args.game, code == 0, found, note):
                print("Could not send the run report (the run's own result is unchanged).", file=sys.stderr)
        return code

    try:
        articles = adapter.collect()
    except Exception as err:  # network errors, a changed format, ...
        print(f"Could not read the {args.game} source: {err}", file=sys.stderr)
        return finish(1, None, f"Could not read the source: {err}")

    for a in articles:
        print(f"{a.external_id}  {a.title}")
        print(f"    {len(a.observations)} items, complete={a.complete}")
        if a.version_release:
            print(f"    version {a.version_release['version']} goes live {a.version_release['released_at']}")
        for problem in a.problems:
            print(f"    PROBLEM: {problem}")
    if not articles:
        print("No current articles to read. Nothing sent.")
        return finish(0, None)
    found = sum(len(a.observations) for a in articles)

    payload = build_payload(adapter.SOURCE, adapter.GAME, articles)
    # Official covers matched to events by name: NTE's own Steam posts (EVT-17), WuWa's Event Preview
    # articles (EVT-18). A problem there never stops the run: events keep their motif.
    covers = ART.get(args.game)
    if covers:
        try:
            payload["art"] = covers()
            print(f"{len(payload['art'])} covers found: " + ", ".join(a["name"] for a in payload["art"]))
        except Exception as err:
            print(f"No covers this time ({err}); sending without them.", file=sys.stderr)
    # Then our own copies on ImageKit, for events the publisher gave no cover. Publisher covers come
    # first, so an event never gets both.
    try:
        covered = {wuwa.slug(a["name"]) for a in payload.get("art", [])}
        missing = [n for n in own_covers.event_names(payload) if wuwa.slug(n) not in covered]
        own = own_covers.find(args.game, missing)
        if own:
            payload["art"] = payload.get("art", []) + own
            print(f"{len(own)} covers from our folder: " + ", ".join(a["name"] for a in own))
    except Exception as err:
        print(f"Could not check our cover folder ({err}); sending without it.", file=sys.stderr)
    if args.print_only:
        print(json.dumps(payload, indent=2, ensure_ascii=False))
        return 0

    if not url or not secret:
        print("Set INGEST_URL and INGEST_SECRET first (see collector/README.md).", file=sys.stderr)
        return 2

    try:
        reply = send(payload, url, secret, dry_run=args.dry_run)
    except (IngestError, OSError) as err:
        print(f"Sending failed: {err}", file=sys.stderr)
        return finish(1, found, f"Sending failed: {err}")

    print(("DRY RUN, nothing saved: " if args.dry_run else "Saved: ") + json.dumps(reply.get("counts", {})))
    if reply.get("art"):
        print(f"    covers attached: {reply['art']}")
    if reply.get("versions"):
        print("    versions: " + json.dumps(reply["versions"]))
    for item in reply.get("items", []):
        status = f" ({item['status']})" if item.get("status") else ""
        print(f"    {item.get('action')}{status}: {item.get('name', item.get('key'))}")
    # A parsing problem is worth a failed run, so it gets noticed
    problems = [p for a in articles for p in a.problems]
    return finish(3, found, f"Parsing problem: {problems[0]}") if problems else finish(0, found)


if __name__ == "__main__":
    raise SystemExit(main())
