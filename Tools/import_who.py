"""Build the offline LMS table from WHO's six expanded percentile spreadsheets."""
import argparse
import csv
import io
import math
import statistics
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

BASE = "https://cdn.who.int/media/docs/default-source/child-growth/child-growth-standards/indicators/"
SOURCES = {
    "wfa": ("weight-for-age/expanded-tables", "c2f79259_11", "54cfa5e8_9"),
    "lhfa": ("length-height-for-age/expandable-tables", "bc36d818_9", "478569a5_9"),
    "hcfa": ("head-circumference-for-age/expanded-tables", "c266c88f_7", "71b282d1_13"),
}
OUT = Path(__file__).resolve().parents[1] / "Cubby" / "WHO" / "Standards.csv"


def read_workbook(content):
    with zipfile.ZipFile(io.BytesIO(content)) as workbook:
        sheet = ET.fromstring(workbook.read("xl/worksheets/sheet1.xml"))
        strings = ET.fromstring(workbook.read("xl/sharedStrings.xml"))
    names = ["".join(item.itertext()) for item in strings]
    rows = sheet.findall(".//{*}row")
    headers = [names[int(cell.findtext("{*}v"))] for cell in rows[0].findall("{*}c")]
    if headers[1:4] != ["L", "M", "S"] or len(rows) != 1858:
        raise ValueError("Unexpected WHO table format or length")
    for day, row in enumerate(rows[1:]):
        values = [float(c.findtext("{*}v")) for c in row.findall("{*}c")[:len(headers)]]
        age, power, median, scale = values[:4]
        if age != day or median <= 0 or scale <= 0:
            raise ValueError(f"Missing or invalid day {day}")
        # Check column order and scale against independently published percentile values.
        for p in (3, 50, 97):
            z = statistics.NormalDist().inv_cdf(p / 100)
            expected = median * (1 + power * scale * z) ** (1 / power) if power else median * math.exp(scale * z)
            if abs(values[headers.index(f"P{p}")] - expected) > 0.01:
                raise ValueError(f"Unexpected P{p} on day {day}: {expected}, {values}")
        yield day, *(format(x, ".10g") for x in (power, median, scale))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--from-dir", type=Path, help="Local workbooks named e.g. wfa-boys.xlsx")
    args = parser.parse_args()
    output = io.StringIO()
    writer = csv.writer(output, lineterminator="\n")
    writer.writerow(("indicator", "sex", "day", "L", "M", "S"))
    for indicator, (folder, boys, girls) in SOURCES.items():
        for sex, version in (("boys", boys), ("girls", girls)):
            name = f"{indicator}-{sex}"
            print(name)
            if args.from_dir:
                raw = (args.from_dir / (name + ".xlsx")).read_bytes()
            else:
                url = BASE + f"{folder}/{name}-percentiles-expanded-tables.xlsx?sfvrsn={version}"
                with urllib.request.urlopen(url, timeout=60) as response:
                    raw = response.read()
            for values in read_workbook(raw):
                writer.writerow((indicator, sex, *values))
    OUT.write_text(output.getvalue(), encoding="utf8")


if __name__ == "__main__":
    main()
