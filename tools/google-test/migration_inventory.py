"""Read the exact Batch 6.2 Flyway inventory from a Spring Boot executable JAR."""
import json
from pathlib import Path
import re
import sys
from zipfile import ZipFile
import zlib


MIGRATION_DIR = "BOOT-INF/classes/db/migration/"
V17_SCRIPT = "V17__teacher_course_assignments.sql"
V17_RESOURCE = "BOOT-INF/classes/db/proposed/" + V17_SCRIPT
ACCEPTED = {16: ("V16__withdraw_rejected_receiving_application.sql", 89205764),
            17: (V17_SCRIPT, -1566952481)}


def checksum(contents):
    # Flyway CRC32 omits the UTF-8 BOM and line terminators.
    crc = 0
    for line in re.split(r"\r\n|\r|\n", contents.decode("utf-8-sig")):
        crc = zlib.crc32(line.encode("utf-8"), crc)
    return crc if crc < 2**31 else crc - 2**32


def inventory(jar, stage_v17=None):
    scripts = {}
    with ZipFile(jar) as archive:
        for entry in archive.infolist():
            path = entry.filename
            if entry.is_dir() or not (path.startswith(MIGRATION_DIR) or path == V17_RESOURCE):
                continue
            name = path.rsplit("/", 1)[-1]
            match = re.fullmatch(r"V([1-9][0-9]*)__\w+\.sql", name, re.ASCII)
            if not match or path not in (MIGRATION_DIR + name, V17_RESOURCE):
                raise ValueError("Unexpected migration resource in executable JAR")
            version = int(match[1])
            if version in scripts or (version == 17) != (path == V17_RESOURCE):
                raise ValueError("Duplicate or misplaced migration in executable JAR")
            contents = archive.read(entry)
            row = (name, checksum(contents))
            if version in ACCEPTED and row != ACCEPTED[version]:
                raise ValueError(f"Packaged V{version} differs from the accepted TEST migration")
            scripts[version] = row
            if path == V17_RESOURCE:
                controlled_sql = contents
    if set(scripts) != set(range(1, 18)):
        raise ValueError("Expected exactly V1 through V17 in executable JAR")
    if stage_v17 is not None:
        stage_v17.mkdir(exist_ok=False)
        (stage_v17 / V17_SCRIPT).write_bytes(controlled_sql)
    return dict(scripts[v] for v in range(1, 18))


if __name__ == "__main__":
    print(json.dumps({"migrations": inventory(Path(sys.argv[1]))}))
