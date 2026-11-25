"""Join normalized assessor and reviewed evidence files by APN."""

import argparse
import csv
import json
import math
import re
import sys
from collections import defaultdict
from datetime import date
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.parse import urlsplit


PARCEL_FIELDS = "apn,address,owner,type,latitude,longitude,source_url"
SALE_FIELDS = "apn,sale_date,seller,buyer,sale_price,arms_length,source_url"
EVIDENCE_FIELDS = "apn,kind,status,observed_on,event_date,source_url,note"
STATUSES = {
    "loan": {"active", "released", "unknown"},
    "tax": {"delinquent", "current", "unknown"},
    "notice": {"active", "resolved", "unknown"},
    "listing": {"listed", "not_found", "unknown"},
}


def iso_date(value):
    parsed = date.fromisoformat(value)
    if parsed.isoformat() != value:
        raise ValueError("Expected a YYYY-MM-DD date")
    return parsed


def source(value):
    url = urlsplit(value)
    if url.scheme not in {"http", "https"} or not url.hostname or url.username or url.password:
        raise ValueError("Expected an HTTP(S) source URL without credentials")
    return value


def apn(value):
    normalized = re.sub(r"[\s-]", "", value).upper()
    if not re.fullmatch(r"[0-9]{8}[A-Z]?", normalized):
        raise ValueError("Expected an eight-digit Maricopa APN with an optional suffix letter")
    return normalized


def interior(lon, lat, ring):
    inside = False
    previous_x, previous_y = ring[-1][:2]
    for coordinate in ring:
        x, y = coordinate[:2]
        if (y > lat) != (previous_y > lat):
            crossing = x + (previous_x - x) * (lat - y) / (previous_y - y)
            if lon < crossing:
                inside = not inside
        previous_x, previous_y = x, y
    return inside


def boundary_polygons(path):
    boundary = json.loads(path.read_text(encoding="utf-8-sig"))
    polygons = []
    for feature in boundary["features"]:
        geometry = feature["geometry"]
        coordinates = geometry["coordinates"]
        if geometry["type"] == "Polygon":
            polygons.append(coordinates)
        elif geometry["type"] == "MultiPolygon":
            polygons.extend(coordinates)
        else:
            raise ValueError("Phoenix boundary must use Polygon or MultiPolygon geometry")
    if not polygons or any(
        not polygon or any(
            len(ring) < 4 or ring[0][:2] != ring[-1][:2] or any(
                not (-180 <= point[0] <= 180 and -90 <= point[1] <= 90) for point in ring
            ) for ring in polygon
        ) for polygon in polygons
    ):
        raise ValueError("Expected closed Phoenix boundary rings in longitude/latitude (WGS84)")
    return polygons


def in_boundary(lon, lat, polygons):
    return any(
        interior(lon, lat, outer) and not any(interior(lon, lat, hole) for hole in holes)
        for outer, *holes in polygons
    )


def rows(path, fields, optional=()):
    required = set(fields.split(","))
    with path.open(newline="", encoding="utf-8-sig") as handle:
        reader = csv.DictReader(handle)
        missing = required - set(reader.fieldnames or [])
        if missing:
            raise ValueError(f"{path.name} is missing columns: {', '.join(sorted(missing))}")
        for row in reader:
            label = f"{path.name}:{reader.line_num}"
            try:
                if None in row or any(row[field] is None for field in required):
                    raise ValueError("CSV row does not match its header")
                clean = {field: row[field].strip() for field in required}
                if any(not value and field not in optional for field, value in clean.items()):
                    raise ValueError("Required value is empty")
                clean["apn"] = apn(clean["apn"])
                yield label, clean
            except ValueError as error:
                raise ValueError(f"{label}: {error}") from error


def parcels(path, polygons):
    output = {}
    seen = set()
    for label, row in rows(path, PARCEL_FIELDS):
        try:
            number = row["apn"]
            if number in seen:
                raise ValueError(f"Duplicate parcel {number}")
            seen.add(number)
            lat, lon = float(row["latitude"]), float(row["longitude"])
            if not (-90 <= lat <= 90 and -180 <= lon <= 180):
                raise ValueError("Invalid latitude or longitude")
            if in_boundary(lon, lat, polygons):
                output[number] = {
                    "apn": number, "address": row["address"], "owner": row["owner"],
                    "type": row["type"], "lat": lat, "lon": lon,
                    "parcelSource": source(row["source_url"]),
                }
        except ValueError as error:
            raise ValueError(f"{label}: {error}") from error
    return output


def sales(path, candidates, snapshot):
    output = defaultdict(list)
    seen = set()
    for label, row in rows(path, SALE_FIELDS, optional=("sale_price",)):
        if row["apn"] not in candidates:
            continue
        try:
            sale_date = iso_date(row["sale_date"])
            if sale_date > snapshot:
                continue
            if row["arms_length"].lower() not in {"true", "false"}:
                raise ValueError("arms_length must be true or false")
            price = float(row["sale_price"]) if row["sale_price"] else None
            if price is not None and (not math.isfinite(price) or price < 0):
                raise ValueError("Invalid sale price")
            record = {
                "date": row["sale_date"], "seller": row["seller"], "buyer": row["buyer"],
                "price": price, "armsLength": row["arms_length"].lower() == "true",
                "source": source(row["source_url"]),
            }
            key = (row["apn"], *record.values())
            if key not in seen:
                seen.add(key)
                output[row["apn"]].append(record)
        except ValueError as error:
            raise ValueError(f"{label}: {error}") from error
    return output


def evidence(path, candidates, snapshot):
    output = defaultdict(list)
    seen = set()
    if not path.exists():
        return output
    for label, row in rows(path, EVIDENCE_FIELDS, optional=("event_date",)):
        if row["apn"] not in candidates:
            continue
        try:
            if iso_date(row["observed_on"]) > snapshot:
                continue
            if row["status"] not in STATUSES.get(row["kind"], set()):
                raise ValueError("Invalid evidence kind or status")
            key = (row["apn"], row["kind"], row["observed_on"])
            if key in seen:
                raise ValueError("Duplicate kind and observation date for parcel")
            seen.add(key)
            output[row["apn"]].append({
                "kind": row["kind"], "status": row["status"], "observedOn": row["observed_on"],
                "eventDate": iso_date(row["event_date"]).isoformat() if row["event_date"] else None,
                "source": source(row["source_url"]), "note": row["note"],
            })
        except ValueError as error:
            raise ValueError(f"{label}: {error}") from error
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=Path("data/input"))
    parser.add_argument("--output", type=Path, default=Path("data/research.json"))
    parser.add_argument("--as-of", type=iso_date, default=date.today())
    args = parser.parse_args()
    if args.as_of > date.today():
        parser.error("--as-of cannot be in the future")
    try:
        polygons = boundary_polygons(args.input / "phoenix.geojson")
        candidates = parcels(args.input / "parcels.csv", polygons)
        transfers = sales(args.input / "sales.csv", candidates, args.as_of)
        reviews = evidence(args.input / "evidence.csv", candidates, args.as_of)
        properties = [
            {**parcel, "sales": transfers[number], "evidence": reviews[number]}
            for number, parcel in sorted(candidates.items()) if transfers[number]
        ]
        dataset = {"version": 1, "asOf": args.as_of.isoformat(), "properties": properties}
        args.output.parent.mkdir(parents=True, exist_ok=True)
        with NamedTemporaryFile(mode="w", encoding="utf-8", dir=args.output.parent, delete=False) as handle:
            temporary = Path(handle.name)
            try:
                json.dump(dataset, handle, ensure_ascii=False, allow_nan=False, indent=2)
                handle.write("\n")
                handle.close()
                temporary.replace(args.output)
            finally:
                temporary.unlink(missing_ok=True)
        print(f"Wrote {len(properties)} Phoenix parcels with transfer history to {args.output}")
    except (OSError, ValueError, KeyError, TypeError, IndexError) as error:
        print(f"Import failed: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
