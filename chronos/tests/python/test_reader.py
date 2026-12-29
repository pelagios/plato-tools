"""Python and JavaScript must read alike, the 100 real dates must stay right, and the
files made from the tables must be up to date."""
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
import agree_reader  # noqa: E402


def test_both_languages_give_the_same_words():
    asked, answered, different = agree_reader.compare(6000)
    assert not different, different[:2]
    assert answered > 2000          # the comparison is of answers, not only of refusals


def test_made_files_are_up_to_date():
    run = subprocess.run([sys.executable, "tools/build.py", "--check"], cwd=ROOT,
                         capture_output=True, text=True)
    assert run.returncode == 0, run.stderr


def test_the_hundred_real_dates():
    run = subprocess.run([sys.executable, "tools/score.py"], cwd=ROOT, capture_output=True, text=True)
    assert run.stdout.startswith("england: 100 of 100 right"), run.stdout
