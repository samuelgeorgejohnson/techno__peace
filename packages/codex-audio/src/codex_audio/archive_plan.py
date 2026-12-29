"""Offline render scheduling contract: time-zone aware, no network or live data."""
from __future__ import annotations
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo
from dataclasses import asdict, dataclass
import hashlib
import json

@dataclass(frozen=True)
class Window:
    index: int
    starts_at_utc: str
    ends_at_utc: str
    playback_seconds: int

def plan_windows(day: date, timezone_name: str, count: int = 6,
                 playback_seconds: int = 60) -> list[Window]:
    """60-second dev blocks by default; honest source coverage, including DST."""
    if not 1 <= count <= 48 or not 1 <= playback_seconds <= 3600:
        raise ValueError("Invalid bounded archive options")
    tz = ZoneInfo(timezone_name)
    start = datetime.combine(day, time.min, tz).astimezone(timezone.utc)
    end = datetime.combine(day + timedelta(days=1), time.min, tz).astimezone(timezone.utc)
    width = end - start
    if width.total_seconds() <= 0:
        raise ValueError("Nonexistent civil day")
    return [Window(i, (start + width * i / count).isoformat(),
                   (start + width * (i+1) / count).isoformat(), playback_seconds)
            for i in range(count)]

def manifest_key(place_id: str, windows: list[Window], source_sha256: str,
                 version: str = "archive-plan-v1") -> str:
    """Stable idempotency key; source checksum must refer to actual source bytes."""
    if len(source_sha256) != 64 or any(c not in "0123456789abcdef" for c in source_sha256):
        raise ValueError("Expected SHA-256 source checksum")
    payload = {"place_id": place_id, "windows": [asdict(w) for w in windows],
               "source_sha256": source_sha256, "version": version}
    return hashlib.sha256(json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
