import unittest

from tripmap.osm import resolve, trace


class RailTests(unittest.TestCase):
    def setUp(self):
        self.data = {
            "lines": {
                key: {"mode": "rail", "operator": "JR西日本"} for key in ("a", "b")
            },
            "stops": {key: {"name": key, "point": None} for key in "甲乙丙"},
            "days": [
                {
                    "legs": [
                        {
                            "id": "out",
                            "via": ["甲", "乙"],
                            "line": "a",
                            "shape": None,
                            "next": "through",
                        },
                        {
                            "id": "on",
                            "via": ["乙", "丙"],
                            "line": "b",
                            "shape": None,
                            "next": "end",
                        },
                    ]
                }
            ],
            "shapes": {},
        }
        self.lines = {"a": [1], "b": [2]}
        self.db = {
            "format": "osm-rail-1",
            "credit": "OSM",
            "timestamp": "test",
            "routes": {"1": [10], "2": [20]},
            "ways": {"10": [1, 2], "20": [2, 3]},
            "nodes": {"1": [135, 35], "2": [135.01, 35], "3": [135.02, 35]},
            "stops": {
                k: [{"name:ja": k}, [x, 35]]
                for k, x in zip("甲乙丙", [135, 135.0081, 135.02])
            },
        }

    def test_shared_junction_beyond_normal_snap(self):
        report = resolve(self.data, self.db, self.lines)
        self.assertFalse(report["unresolved"])
        self.assertEqual(len(report["routes"]), 2)
        a, b = self.data["shapes"].values()
        self.assertEqual(
            a["geometry"]["coordinates"][-1], b["geometry"]["coordinates"][0]
        )
        self.assertEqual(self.data["stops"]["乙"]["point"], [135.0081, 35])

    def test_same_position_different_node_is_not_a_junction(self):
        self.db["nodes"]["4"] = self.db["nodes"]["2"]
        self.db["ways"]["20"] = [4, 3]
        report = resolve(self.data, self.db, self.lines)
        self.assertEqual(set(report["unresolved"]), {"out", "on"})
        self.assertFalse(self.data["shapes"])

    def test_preserve_recorded_geometry_and_points(self):
        self.data["days"][0]["legs"][0]["shape"] = "recorded"
        self.data["stops"]["甲"]["point"] = [135.0001, 35]
        report = resolve(self.data, self.db, self.lines)
        self.assertEqual(set(report["routes"]), {"on"})
        self.assertEqual(self.data["stops"]["甲"]["point"], [135.0001, 35])
        self.assertEqual(self.data["days"][0]["legs"][0]["shape"], "recorded")

    def test_operator_mismatch(self):
        self.db["stops"]["甲"][0]["operator"] = "京阪電気鉄道"
        self.assertIn("out", resolve(self.data, self.db, self.lines)["unresolved"])

    def test_alternative_platform_avoids_distant_crossover(self):
        edges = {1: {3: 10000}, 2: {3: 100}, 3: {1: 10000, 2: 100}}
        self.assertEqual(
            trace([{1: (0, "a"), 2: (10, "a")}, {3: (0, "b")}], [edges]), [[2, 3]]
        )

    def test_ordered_via(self):
        edges = {1: {2: 1, 3: 1}, 2: {1: 1, 3: 1}, 3: {1: 1, 2: 1}}
        layers = [{n: (0, str(n))} for n in (1, 3, 2)]
        self.assertEqual(trace(layers, [edges, edges]), [[1, 3], [3, 2]])
