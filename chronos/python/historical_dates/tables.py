"""Read the shared tables in data/."""
import csv
import functools
import os
import pathlib

_HERE = pathlib.Path(__file__).resolve().parent


def data_folder():
    """The folder of tables: beside the package if installed, else the repository's."""
    override = os.environ.get("HISTORICAL_DATES_DATA")
    if override:
        return pathlib.Path(override)
    packaged = _HERE / "data"
    return packaged if packaged.is_dir() else _HERE.parents[1] / "data"


@functools.lru_cache(maxsize=None)
def table(name):
    """All rows of data/<name>.csv, as a tuple of dictionaries."""
    with open(data_folder() / f"{name}.csv", encoding="utf-8", newline="") as handle:
        return tuple(csv.DictReader(handle))
