"""Draw real dates from printed editions, by a fixed rule and a fixed seed.

This only finds and draws the wordings. It does not read them: the expected
answers in england.csv were worked out by hand from the editor's date.

    python draw.py FOLDER      (downloads each book's page text into FOLDER)

For each book, every date that fits the pattern is listed, shuffled with the
seed 1752, and taken from the top. Draws that are not usable dates are skipped,
and skipped.csv gives the reason for each.
"""
import html
import json
import pathlib
import random
import re
import sys
import urllib.parse
import urllib.request

JEAYES = (r'Dat\. (?:(?!Dat\.).){4,150}?\[[^\]\[]{3,14}?[\]JlT^]'
          r'[^\[]{4,45}\[ ?1\d{3}(?:-\d+)?\]')
LINCOLN = (r'\d{1,3}\. (?:At [^\[\]]{3,40}, )?[Oo]n (?:the )?'
           r'[^\[\]]{8,110}\[[^\]]{4,40}\]')
LANCASTER = r'At [^\[\]]{3,25}, on [^\[\]]{10,110}\[[^\]]{4,40}\]'
BOOKS = [  # archive.org identifier, pattern, how many to list
    ("cu31924028029050", JEAYES, 40),
    ("descriptivecatal00cobhrich", JEAYES, 14),
    ("cu31924029786286", JEAYES, 12),
    ("abstractsoffinal00lond", LINCOLN, 32),
    ("p2finalconcords00lacauoft", LANCASTER, 20),
    ("pastonletters02gairiala", "paston", 40),
]


def pages(book, folder):
    """Yield (leaf number, text) for each page image of a book."""
    path = folder / f"{book}_djvu.xml"
    if not path.exists():
        meta = json.load(urllib.request.urlopen(f"https://archive.org/metadata/{book}"))
        name = next(f["name"] for f in meta["files"] if f["name"].endswith("_djvu.xml"))
        url = f"https://archive.org/download/{book}/{urllib.parse.quote(name)}"
        path.write_bytes(urllib.request.urlopen(url).read())
    xml = path.read_text(errors="replace")
    for leaf, page in enumerate(xml.split("<OBJECT ")[1:]):
        words = re.findall(r"<WORD[^>]*>([^<]*)</WORD>", page)
        yield leaf, html.unescape(" ".join(w.strip() for w in words))


def draw(book, pattern, count, folder):
    text, starts = "", []
    for leaf, page in pages(book, folder):
        starts.append((len(text), leaf))
        text += page + " "
    text = re.sub(r"\s", " ", text)
    if pattern == "paston":
        # Every letter's heading: "493. A.D. 1464, 10 Sept.", "660. A.D. 1470 (?) [28] Dec."
        heads = list(re.finditer(r"\d{3}\. +A\. ?D\. +\[?14\d\d[^A-Z]{0,14}(?:[A-Z][a-z]+)?", text))
        found = []
        for this, following in zip(heads, heads[1:]):
            part = text[this.start():following.start()]
            close = re.search(r"(?i)wr[iye]t+[eyi]n[^.]{8,170}(?:day|eve|evyn|fest"
                              r"|feste|weke|morwe|even)\b[^.]{0,80}", part)
            if close and not re.search(r"(?i)the [ivxjl]+[a-z]* day of", close[0]):
                found.append((this.start(), f"{this[0]} || {close[0]}"))
    else:
        found = [(m.start(), m[0]) for m in re.finditer(pattern, text)]
    random.Random(1752).shuffle(found)
    for order, (at, words) in enumerate(found[:count], 1):
        leaf = [n for start, n in starts if start <= at][-1]
        yield order, len(found), leaf, words


if __name__ == "__main__":
    folder = pathlib.Path(sys.argv[1])
    for book, pattern, count in BOOKS:
        for order, total, leaf, words in draw(book, pattern, count, folder):
            print(f"{book}\t{order}/{total}\tn{leaf}\t{words}")
