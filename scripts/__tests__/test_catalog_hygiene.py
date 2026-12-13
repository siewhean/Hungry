import sys
import unittest
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parents[1]
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from catalog_hygiene import is_blocked_image_url, is_food_court_operator_name
from dish_taxonomy import lookup_dish_taxonomy


class CatalogHygieneTests(unittest.TestCase):
    def test_all_12_singapore_noodle_costume_dishes_and_shorthands_resolve(self):
        samples = [
            "Katong Laksa",
            "Hokkien Mee",
            "CKT",
            "BCM",
            "Wonton Mee",
            "Har Mee",
            "Mee Rebus",
            "Mee Siam",
            "Mee Soto",
            "Mee Goreng",
            "Lor Mee",
            "Fishball Noodles",
        ]
        for sample in samples:
            entry = lookup_dish_taxonomy(sample)
            self.assertIsNotNone(entry, f"Missing taxonomy for {sample}")

    def test_blocked_delivery_cdn_urls_are_rejected(self):
        self.assertTrue(is_blocked_image_url("https://food-cms.grab.com/img/laksa.jpg"))
        self.assertTrue(is_blocked_image_url("https://d1sag4ddilekf6.cloudfront.net/compressed/abc.jpg"))
        self.assertTrue(is_blocked_image_url("https://images.deliveryhero.io/image/fd-sg/123.jpg"))
        self.assertTrue(is_blocked_image_url("https://www.foodpanda.sg/images/laksa.jpg"))
        self.assertFalse(is_blocked_image_url("https://cdn.hungry.sg/dishes/laksa.webp"))

    def test_food_court_operators_are_flagged(self):
        for operator in ("Koufu", "Kopitiam", "Food Republic", "Malaysia Boleh!", "Kimly Coffeeshop"):
            self.assertTrue(is_food_court_operator_name(operator))
        self.assertFalse(is_food_court_operator_name("Tian Tian Hainanese Chicken Rice"))


if __name__ == "__main__":
    unittest.main()
