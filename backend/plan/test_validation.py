import unittest

from plan.validation import parse_plan_request


def valid_data(**overrides):
    data = {
        "origin": "32.78,-96.80",
        "destination": "29.76,-95.37",
        "departure": "2026-12-20T08:00:00-06:00",
        "load_lb": 40000,
        "interval_miles": 25,
    }
    data.update(overrides)
    return data


class ParsePlanRequestTests(unittest.TestCase):
    def test_full_valid_request(self):
        plan = parse_plan_request(valid_data())
        self.assertEqual(plan.origin, (32.78, -96.8))
        self.assertEqual(plan.destination, (29.76, -95.37))
        self.assertEqual(plan.departure.isoformat(), "2026-12-20T08:00:00-06:00")
        self.assertEqual(plan.load_lb, 40000.0)
        self.assertEqual(plan.interval_miles, 25)

    def test_default_interval_is_25(self):
        data = valid_data()
        del data["interval_miles"]
        self.assertEqual(parse_plan_request(data).interval_miles, 25)

    def test_string_load_accepted(self):
        self.assertEqual(parse_plan_request(valid_data(load_lb="35000")).load_lb, 35000.0)

    def test_zero_load_rejected(self):
        with self.assertRaises(ValueError):
            parse_plan_request(valid_data(load_lb=0))

    def test_negative_load_rejected(self):
        with self.assertRaises(ValueError):
            parse_plan_request(valid_data(load_lb=-5))

    def test_bool_load_rejected(self):
        with self.assertRaises(ValueError):
            parse_plan_request(valid_data(load_lb=True))

    def test_origin_without_comma_rejected(self):
        with self.assertRaises(ValueError):
            parse_plan_request(valid_data(origin="32.78 -96.80"))

    def test_latitude_91_rejected(self):
        with self.assertRaises(ValueError):
            parse_plan_request(valid_data(origin="91,-96.80"))

    def test_longitude_minus_181_rejected(self):
        with self.assertRaises(ValueError):
            parse_plan_request(valid_data(destination="29.76,-181"))

    def test_naive_departure_rejected(self):
        with self.assertRaises(ValueError):
            parse_plan_request(valid_data(departure="2026-12-20T08:00:00"))

    def test_departure_with_offset_accepted(self):
        plan = parse_plan_request(valid_data(departure="2026-12-20T08:00:00+00:00"))
        self.assertIsNotNone(plan.departure.utcoffset())

    def test_interval_15_rejected(self):
        with self.assertRaises(ValueError):
            parse_plan_request(valid_data(interval_miles=15))

    def test_missing_destination_rejected(self):
        data = valid_data()
        del data["destination"]
        with self.assertRaisesRegex(ValueError, "destination"):
            parse_plan_request(data)

    def test_non_dict_input_rejected(self):
        with self.assertRaises(ValueError):
            parse_plan_request(["32.78,-96.80"])


if __name__ == "__main__":
    unittest.main()
