"""Offline checks for the shared build receipt and the CI-only Flyway location."""
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools/google-test"))
from migration_inventory import ACCEPTED, MIGRATION_DIR, V17_RESOURCE, V17_SCRIPT, inventory


class PackagedMigrations(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        db = ROOT / "backend/src/main/resources/db"
        self.resources = {MIGRATION_DIR + p.name: p.read_bytes() for p in (db / "migration").glob("*.sql")}
        self.resources[V17_RESOURCE] = (db / "proposed" / V17_SCRIPT).read_bytes()

    def jar(self):
        path = self.root / "example.jar"
        with ZipFile(path, "w") as archive:
            for name, contents in self.resources.items():
                archive.writestr(name, contents)
        return path

    def test_receipt_from_packaged_files_and_exact_controlled_stage(self):
        self.resources["BOOT-INF/classes/db/proposed/V18__unapproved.sql"] = b"example"
        output = self.root / "controlled"
        result = inventory(self.jar(), output)
        self.assertEqual(list(range(1, 18)), [int(n.split("__")[0][1:]) for n in result])
        for name, crc in ACCEPTED.values():
            self.assertEqual(crc, result[name])
        self.assertEqual([V17_SCRIPT], [p.name for p in output.iterdir()])
        self.assertEqual(self.resources[V17_RESOURCE], (output / V17_SCRIPT).read_bytes())

    def test_missing_version(self):
        del self.resources[V17_RESOURCE]
        with self.assertRaises(ValueError):
            inventory(self.jar())

    def test_duplicate_version_in_default_location(self):
        self.resources[MIGRATION_DIR + V17_SCRIPT] = self.resources[V17_RESOURCE]
        with self.assertRaises(ValueError):
            inventory(self.jar())

    def test_unexpected_version_in_default_location(self):
        self.resources[MIGRATION_DIR + "V18__unapproved.sql"] = b"example"
        with self.assertRaises(ValueError):
            inventory(self.jar())

    def test_altered_accepted_sql_is_rejected_for_staging(self):
        self.resources[V17_RESOURCE] += b"-- edit\n"
        stage = self.root / "controlled"
        with self.assertRaises(ValueError):
            inventory(self.jar(), stage)
        self.assertFalse(stage.exists())
