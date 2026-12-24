"""Pure catalogue hygiene helpers (blocked delivery CDN check & food-court operator guard)."""

BAD_IMAGE_HOSTS = (
    "images.unsplash.com",
    "source.unsplash.com",
    "picsum.photos",
    "wikimedia.org",
    "food.grab.com",
    "food-cms.grab.com",
    "d1sag4ddilekf6.cloudfront.net",
    "images.deliveryhero.io",
    "foodpanda.",
    "plus-white.svg",
    "placeholder",
)

FOOD_COURT_OPERATOR_NAMES = frozenset(
    {
        "koufu",
        "kopitiam",
        "food republic",
        "malaysia boleh!",
        "malaysia boleh",
        "food junction",
        "cantine",
        "bagus",
        "kimly coffeeshop",
    }
)


def is_food_court_operator_name(name: str) -> bool:
    """True when a venue name is an institutional food-court operator rather than an independent stall."""
    normalized = str(name or "").strip().lower()
    return bool(normalized) and normalized in FOOD_COURT_OPERATOR_NAMES


def is_blocked_image_url(url: str) -> bool:
    """True when an image URL is empty or hosted on a blocked third-party delivery CDN / placeholder."""
    lower = str(url or "").strip().lower()
    if not lower:
        return True
    return any(host in lower for host in BAD_IMAGE_HOSTS)
