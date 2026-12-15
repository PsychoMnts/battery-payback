"""Replay cumulative battery meter readings without a Home Assistant runtime."""

import json
import unittest
from datetime import datetime, timedelta, timezone

from efficiency import BatteryEfficiency


class BatteryReplay:
    def __init__(self):
        self.rte = BatteryEfficiency()
        self.sources = ["sensor.soc", "sensor.ac", "sensor.pv", "sensor.home", "sensor.export"]
        self.rte.configure(self.sources)
        self.now = datetime(2026, 12, 1, tzinfo=timezone.utc)
        self.counters = [10.0, 0.0, 8.0, 0.0]
        self.status = "collecting"

    def poll(self, soc, *, ac=0.0, pv=0.0, home=0.0, export=0.0, missing_pv=False):
        self.now += timedelta(minutes=5)
        for index, delta in enumerate((ac, pv, home, export)):
            self.counters[index] += delta
        ac_meter, pv_meter, home_meter, export_meter = self.counters
        self.status = self.rte.observe(
            self.now, soc, (ac_meter, None if missing_pv else pv_meter, home_meter, export_meter),
        )

    def rest(self, soc):
        for _ in range(4):
            self.poll(soc)

    def train(self, *lows):
        for low in lows:
            self.poll(70)
            self.poll(low, home=0.5)
            self.rest(low)
            self.now += timedelta(days=1)
        self.poll(lows[-1])

    def cycle(self, low, *, ac=1.0, pv=0.0, home=0.88, export=0.0, peak=65):
        self.poll(peak, ac=ac, pv=pv)
        self.poll(low, home=home, export=export)
        self.rest(low)

    def summary(self):
        return self.rte.summary(self.status)


class TestBatteryEfficiency(unittest.TestCase):
    def test_learns_recurring_low_and_weights_complete_cycles_by_energy(self):
        replay = BatteryReplay()
        replay.train(13, 8, 12)
        self.assertIsNone(replay.summary()["low_soc"])
        self.assertEqual(replay.summary()["matching_days"], 2)
        self.assertEqual(replay.summary()["required_days"], 3)
        replay.train(14)
        self.assertEqual(replay.summary()["low_soc"], 12)
        replay.rest(13)
        replay.cycle(13, ac=0.02, home=0.024, peak=13)
        replay.cycle(13, ac=0.4, home=0.36, peak=20)
        self.assertEqual(replay.summary()["cycles"], 0)
        replay.cycle(14, ac=0.5, pv=0.5, home=0.8, export=0.08)
        replay.cycle(13, ac=2, home=1.6)
        self.assertIsNone(replay.summary()["value"])
        replay.cycle(12, ac=1, home=0.92)
        summary = replay.summary()
        self.assertEqual(summary["cycles"], 3)
        self.assertAlmostEqual(summary["charged_kwh"], 4)
        self.assertAlmostEqual(summary["discharged_kwh"], 3.4)
        self.assertAlmostEqual(summary["value"], 0.85)

    def test_todays_rest_point_only_counts_after_midnight(self):
        replay = BatteryReplay()
        replay.train(13, 14)
        replay.poll(65, ac=1)
        replay.poll(12, home=0.88)
        replay.rest(12)
        self.assertEqual(replay.summary()["matching_days"], 2)
        self.assertIsNone(replay.summary()["low_soc"])
        replay.now += timedelta(days=1)
        replay.poll(12)
        self.assertEqual(replay.summary()["low_soc"], 12)

    def test_rejects_missing_meter_gap_reset_and_impossible_result(self):
        replay = BatteryReplay()
        replay.train(13, 13, 13)
        replay.rest(13)
        replay.poll(65, ac=1)
        replay.poll(42, home=0.4, missing_pv=True)
        self.assertEqual(replay.summary()["status"], "waiting_for_meters")
        replay.poll(13, home=0.48)
        replay.rest(13)
        replay.poll(65, ac=1)
        replay.now += timedelta(minutes=10)
        replay.poll(13, home=0.88)
        replay.rest(13)
        replay.poll(65, ac=1)
        replay.poll(13, home=-2)
        replay.rest(13)
        replay.cycle(13, ac=1, home=1.1)
        self.assertEqual(replay.summary()["cycles"], 0)
        self.assertEqual(replay.summary()["rejected_cycles"], 1)
        replay.cycle(13)
        self.assertEqual(replay.summary()["cycles"], 1)

    def test_persists_results_and_relearns_after_a_structural_change(self):
        replay = BatteryReplay()
        replay.train(13, 13, 13)
        replay.rest(13)
        replay.cycle(13)
        saved = json.loads(json.dumps(replay.rte.as_dict()))
        replay.rte = BatteryEfficiency()
        replay.rte.restore(saved)
        self.assertFalse(replay.rte.configure(replay.sources))
        self.assertEqual(replay.summary()["cycles"], 1)
        replay.now += timedelta(days=1)
        replay.train(24, 24)
        self.assertEqual(replay.summary()["low_soc"], 13)
        replay.train(24)
        self.assertEqual(replay.summary()["low_soc"], 24)
        self.assertEqual(replay.summary()["cycles"], 0)
        replay.rest(24)
        replay.cycle(24)
        self.assertEqual(replay.summary()["cycles"], 1)
        replay.rte.configure([*replay.sources[:-1], "sensor.other_export"])
        self.assertIsNone(replay.summary()["low_soc"])
        self.assertEqual(replay.summary()["cycles"], 0)

    def test_results_expire_without_new_cycles(self):
        replay = BatteryReplay()
        replay.train(13, 13, 13)
        replay.rest(13)
        for _ in range(3):
            replay.cycle(13)
        self.assertAlmostEqual(replay.summary()["value"], 0.88)
        replay.now += timedelta(days=31)
        replay.poll(13)
        self.assertIsNone(replay.summary()["value"])
        self.assertIsNone(replay.summary()["low_soc"])
        self.assertEqual(replay.summary()["cycles"], 0)
