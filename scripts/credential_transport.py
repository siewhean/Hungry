"""Local validation for operator tools that attach service credentials."""

from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, build_opener


def api_origin(url: str, *, allow_loopback_http: bool = False):
    if any(ord(char) <= 32 or ord(char) == 127 for char in url):
        raise ValueError("API URL must not contain whitespace or control characters")
    origin = urlsplit(url)
    loopback = origin.hostname in {"localhost", "127.0.0.1", "::1"}
    if (
        not origin.hostname
        or origin.username is not None
        or origin.password is not None
        or origin.path not in {"", "/"}
        or origin.query
        or origin.fragment
        or (origin.port not in {None, 443} and not loopback)
        or (origin.scheme != "https" and not (allow_loopback_http and loopback and origin.scheme == "http"))
    ):
        raise ValueError("API URL must be a bare HTTPS origin (HTTP only for explicitly allowed loopback)")
    return origin


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def open_credentialed(request, *, timeout: int):
    return build_opener(_NoRedirect()).open(request, timeout=timeout)
