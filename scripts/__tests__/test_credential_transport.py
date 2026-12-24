import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from credential_transport import api_origin


class CredentialTransportTests(unittest.TestCase):
    def test_hosted_https_origin(self):
        self.assertEqual(api_origin("https://staging.example.test/").hostname, "staging.example.test")

    def test_loopback_http_requires_explicit_permission(self):
        self.assertEqual(api_origin("http://localhost:54321", allow_loopback_http=True).hostname, "localhost")
        with self.assertRaises(ValueError):
            api_origin("http://localhost:54321")

    def test_remote_http_is_not_a_loopback_exception(self):
        with self.assertRaises(ValueError):
            api_origin("http://staging.example.test", allow_loopback_http=True)


if __name__ == "__main__":
    unittest.main()
