import json
import re
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

from tripmap.pois import load_pois, validate


class PlaceTests(unittest.TestCase):
    def setUp(self):
        spec = (Path(__file__).parents[1] / 'docs/archive-v2.md').read_text()
        self.obj = json.loads(re.findall(r'```json\n(.*?)```', spec, re.S)[-1])
        self.places = self.obj['places']
        self.visits = self.places['r-ccs']['visits']
        self.days = [dict(date=v['date'], legs=[dict(journey=v[k]) for k in ('after', 'before')])
                     for v in self.visits]

    def test_example(self):
        validate(self.places, self.days)
        self.visits[0]['before'] = self.visits[1]['before']
        validate(self.places, self.days)  # overnight stay
        self.visits[0]['during'] = self.visits[0]['after']
        with self.assertRaisesRegex(ValueError, 'conflicting'):
            validate(self.places, self.days)

    def test_references(self):
        for key, value in [('id', 'r-ccs'), ('after', 'missing'), ('date', '2026-12-12'),
                           ('before', self.visits[0]['after'])]:
            with self.subTest(key=key), self.assertRaises(ValueError):
                old = self.visits[0][key]
                self.visits[0][key] = value
                validate(self.places, self.days)
            self.visits[0][key] = old

    def test_overlay(self):
        from unittest.mock import patch
        with tempfile.TemporaryDirectory() as tmp, patch('tripmap.pois.load_trip',
                return_value=({'days': self.days}, {})):
            root = Path(tmp)
            with ZipFile(root / 'kansai-2026.pois.zip', 'w') as z:
                z.writestr('pois.json', json.dumps(self.obj))
            self.assertEqual(load_pois('kansai-2026', root), self.places)
            (root / 'kansai-2026.pois.local.json').write_text('{"r-ccs":null}')
            self.assertEqual(load_pois('kansai-2026', root), {})
