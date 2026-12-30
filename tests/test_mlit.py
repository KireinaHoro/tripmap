import unittest

from tripmap.mlit import graph, resolve, trace


class RoutingTests(unittest.TestCase):
    def test_branch_meets_interior_vertex(self):
        a, junction, b, c, d = [[n, 35] for n in range(5)]
        edges = graph(iter([[a, junction, b], [c, junction]]))
        self.assertEqual(trace(edges, [a, c]), [a, junction, c])
        self.assertEqual(trace(edges, [c, a]), [c, junction, a])
        crossing = graph([[a, junction, b], [c, junction, d]])
        self.assertIsNone(trace(crossing, [a, c]))

    def test_ordered_anchors(self):
        a, b, c, d = [[n, 35] for n in range(4)]
        via = [1.5, 36]
        edges = graph([[a, b], [b, c], [b, via, c], [d, c]])
        self.assertEqual(trace(edges, [d, a]), [d, c, b, a])
        self.assertIsNone(trace(edges, [a, [8, 35]]))
        self.assertEqual(trace(graph([[a, b], [b, via], [via, c], [c, d], [b, c]]),
                               [a, via, d]), [a, b, via, c, d])

    def setUp(self):
        self.leg = dict(id="out", line="line", via=["a", "b"], shape=None)
        self.data = dict(
            stops={"a": dict(name="甲", point=None), "b": dict(name="乙", point=None)},
            lines={"line": dict(operator="南海電鉄", name="南海空港線", mode="rail")},
            days=[dict(legs=[self.leg])], shapes={})
        a = [[135, 34], [135.2, 34]]
        b = [[135.8, 34], [136, 34]]
        self.db = {
            "stations": {
                "甲": [["南海電気鉄道", "空港線", "01", a, "01"],
                      ["別会社", "空港線", "03", b, "03"]],
                "乙": [["南海電気鉄道", "空港線", "02", b, "02"]]},
            "tracks": {"南海電気鉄道/空港線": [a, [b[0], [135.5, 34.1], a[1]], b]}}

    def test_station_to_station(self):
        report = resolve(self.data, self.db, {})
        self.assertFalse(report["unresolved"])
        self.assertEqual(report["stations"], {"a": "01", "b": "02"})
        shape = self.data["shapes"][self.leg["shape"]]
        self.assertEqual(shape["geometry"]["coordinates"], [
            [135.1, 34], [135.2, 34], [135.5, 34.1], [135.8, 34], [135.9, 34]])

    def test_ambiguous_and_pinned(self):
        self.db["stations"]["甲"].append(["南海電気鉄道", "空港線", "04",
                                         [[138, 34], [139, 34]], "04"])
        report = resolve(self.data, self.db, {})
        self.assertEqual(report["unresolved"]["a"], ["01", "04"])
        self.assertIsNone(self.leg["shape"])
        report = resolve(self.data, self.db, {"stations": {"a": "01"}})
        self.assertFalse(report["unresolved"])

    def test_disconnected(self):
        self.db["tracks"]["南海電気鉄道/空港線"].pop(1)
        report = resolve(self.data, self.db, {})
        self.assertEqual(report["unresolved"]["out"], "disconnected")
        self.assertIsNone(self.leg["shape"])

    def test_existing_data_wins(self):
        self.leg["shape"] = "recorded"
        self.data["stops"]["a"]["point"] = [135, 34]
        resolve(self.data, self.db, {})
        self.assertEqual(self.leg["shape"], "recorded")
        self.assertEqual(self.data["stops"]["a"]["point"], [135, 34])
