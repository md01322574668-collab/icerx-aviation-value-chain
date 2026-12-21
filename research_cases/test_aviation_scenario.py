import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


SCRIPT = Path(__file__).with_name("aviation_scenario.py")
COMMERCIAL = dict(departures=100, seats_per_departure=150, load_factor_percent=80,
                  net_fare_per_passenger=120, ancillary_per_passenger=15,
                  variable_cost_per_departure=12000, period_fixed_cost=150000)
SAF = dict(total_fuel_energy_mj=1_000_000, saf_energy_share_percent=20,
           conventional_lifecycle_gco2e_per_mj=100, saf_lifecycle_gco2e_per_mj=50)


class ScenarioCLI(unittest.TestCase):
    def run_scenario(self, kind, values):
        with tempfile.TemporaryDirectory() as root:
            path = Path(root) / "scenario.json"
            path.write_text(json.dumps(values), encoding="utf-8")
            return subprocess.run([sys.executable, str(SCRIPT), kind, str(path)],
                                  capture_output=True, text=True)

    def test_commercial(self):
        run = self.run_scenario("commercial", COMMERCIAL)
        self.assertEqual(run.returncode, 0, run.stderr)
        result = json.loads(run.stdout)
        self.assertIn("operator-supplied", result["basis"])
        self.assertEqual(result["outputs"]["operating_contribution"], "270000.000000")
        self.assertEqual(result["outputs"]["break_even_load_factor_percent"], "66.666667")
        impossible = self.run_scenario("commercial", dict(COMMERCIAL, period_fixed_cost=100_000_000))
        self.assertGreater(float(json.loads(impossible.stdout)["outputs"]["break_even_load_factor_percent"]), 100)
        zero = self.run_scenario("commercial", dict(COMMERCIAL, net_fare_per_passenger=0, ancillary_per_passenger=0))
        self.assertIsNone(json.loads(zero.stdout)["outputs"]["break_even_load_factor_percent"])

    def test_saf(self):
        run = self.run_scenario("saf", SAF)
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(json.loads(run.stdout)["outputs"]["avoided_lifecycle_tco2e"], "10.000000")
        worse = self.run_scenario("saf", dict(SAF, conventional_lifecycle_gco2e_per_mj=0))
        result = json.loads(worse.stdout)["outputs"]
        self.assertEqual(result["avoided_lifecycle_tco2e"], "-10.000000")
        self.assertIsNone(result["avoided_lifecycle_percent"])

    def test_rejects_invalid_inputs(self):
        for changed in (dict(SAF,saf_energy_share_percent=101), dict(SAF,total_fuel_energy_mj=True),
                        dict(SAF,total_fuel_energy_mj=float("inf")), dict(SAF,extra=1)):
            with self.subTest(changed=changed):
                run = self.run_scenario("saf", changed)
                self.assertEqual(run.returncode, 2)
                self.assertEqual(run.stdout, "")
