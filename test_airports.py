import unittest
from aviation_value_chain import aggregate

DATA = b"ident,type,iso_country,scheduled_service,iata_code\na,large_airport,CN,yes,AAA\nb,heliport,CN,no,\nc,closed,CN,yes,CCC\nd,medium_airport,US,yes,DDD\na,large_airport,CN,yes,AAA\n"

class AirportTest(unittest.TestCase):
    def test_inventory_counts(self):
        self.assertEqual(aggregate(DATA,"CN"),[{"country":"CN","listed_sites":2,
            "scheduled_sites":1,"iata_coded_sites":1,"scheduled_share_pct":50.0,
            "by_type":{"heliport":1,"large_airport":1}}])

    def test_global_order(self):
        self.assertEqual([r["country"] for r in aggregate(DATA)],["CN","US"])

    def test_country_with_no_records(self):
        with self.assertRaisesRegex(ValueError,"No listed"):
            aggregate(DATA,"GB")
