from datetime import datetime
from zoneinfo import ZoneInfo

from office import constants


def generated_title(now: datetime) -> str:
    local = now.astimezone(ZoneInfo(constants.OFFICE_TIMEZONE))
    period = "morning" if local.hour < 12 else "afternoon" if local.hour < 18 else "evening"
    weekday = (
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
        "Sunday",
    )[local.weekday()]
    choices = {
        "morning": [
            "The Caffeinated Crumb Expedition",
            "Operation: Pastry Sunrise",
            "The Early Bird Biscuit Bureau",
        ],
        "afternoon": [
            "The Biscuit Situation",
            "Operation: Midday Munch",
            "The Espresso Errand Society",
        ],
        "evening": [
            "The Twilight Tart Patrol",
            "Operation: Moonlit Muffin",
            "The Night Owl Nibble Run",
        ],
    }
    # Stable choice per instant means retries never create different preview titles;
    # only the successfully inserted title is persisted and displayed.
    index = (local.toordinal() + local.hour + local.minute) % len(choices[period])
    return f"{weekday} {period} — {choices[period][index]}"
