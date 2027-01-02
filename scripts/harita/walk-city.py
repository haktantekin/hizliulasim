"""Inspect or advance the local Geofabrik PBF using ordered, downloaded diffs."""
from contextlib import closing
import json
import os
from pathlib import Path
import sys

import osmium as osm

file = Path(sys.argv[1])
with osm.io.Reader(str(file), osm.osm.NOTHING) as reader:
    source = reader.header().get("osmosis_replication_base_url").rstrip("/")
    sequence = int(reader.header().get("osmosis_replication_sequence_number"))
    date = reader.header().get("osmosis_replication_timestamp")
if source != "https://download.geofabrik.de/europe/turkey/updates" or not date:
    raise ValueError("Wrong replication source")
if len(sys.argv) == 2:
    print(json.dumps(dict(sequence=sequence, date=date)))
else:
    target, stamp, stage = int(sys.argv[2]), sys.argv[3], Path(sys.argv[4])
    if target <= sequence or stamp <= date:
        raise ValueError("Refusing out-of-order changes")
    changes = osm.MergeInputReader()
    for i in range(sequence + 1, target + 1):
        changes.add_file(str(stage / f"{i}.osc.gz"))
    temp = stage / "next.osm.pbf"
    header = osm.io.Header()
    header.set("sorting", "Type_then_ID")
    header.set("osmosis_replication_base_url", source)
    header.set("osmosis_replication_timestamp", stamp)
    header.set("osmosis_replication_sequence_number", str(target))
    with osm.io.Reader(str(file)) as reader, closing(osm.io.Writer(str(temp), header)) as writer:
        changes.apply_to_reader(reader, writer, False)
    os.replace(temp, file)
