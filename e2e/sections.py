"""The browser checks' sections: the one list of them, how they are shared among the gates' jobs, and the guards that
none is dropped without notice. No dependency: the gates' `plan` and `same-checks` jobs run it with the plain python3.

    python3 e2e/sections.py --list                      every section, its seconds in each mode
    python3 e2e/sections.py --plan=e2e:7,prove-it-fails:4   the jobs' matrix, as JSON: the sections shared out by their seconds
    python3 e2e/sections.py --check [app_test.py]       every check in the source belongs to a section listed here
    python3 e2e/sections.py --join=DIR                  after the jobs: DIR holds what each recorded (app_test.py --record=)

A new section is one line here, anywhere in the list; a new check in a section needs nothing here. What cannot happen
in silence, and what says so:
- a function of checks that no section reaches (never listed, or its line taken out): --check, in the unit tests;
- a section that no job ran, that two ran, or that stopped early: --join, from the sections each job recorded;
- a check in the source that was not run: --join, from the line of each check() and attempt() reached, in each mode (not_run());
- a check that ran in one mode and not in the other: --join, from the names;
- checks deleted from the source, many at once: --join, by CHECKS_AT_LEAST.
"""
import ast, json, pathlib, sys

# name, the function of e2e/app_test.py that runs it (given those of pw, url and tmp that it names), and about how many seconds
# it takes in the gates against the build and against the page with no tools: only how the jobs are balanced, so a figure
# (these are of 22 December 2026) need not be exact, and a section with none is taken for DEFAULT. The seconds of each are in every job's log ("section …").
DEFAULT = (60, 30)
SECTIONS = [
    ('main-page', 'main_page_checks', 112, 217),       # one page and one profile from its first check to its last: not to be divided
    ('front-page', 'front_checks', 70, 41),            # one browser
    ('myd-door', 'myd_door_checks', 74, 9),
    ('review-progress', 'review_progress_checks', 35, 7),
    ('page-shell', 'page_shell_checks', 58, 30),
    ('methodos', 'methodos_checks', 27, 14),
    ('chora-layout', 'chora_layout_checks', 12, 7),
    ('chora', 'chora_checks', 103, 171),               # Chora's in three, each in a profile of its own: opening and reading,
    ('chora-draw', 'chora_draw_checks', 113, 140),     # drawing and saving,
    ('chora-permissions', 'chora_permissions_checks', 125, 121),   # and permissions and basemaps
    ('chora-adopt', 'chora_adopt_checks', 46, 12),
    ('map-your-data', 'map_your_data_checks', 11, 1),
    ('recipes', 'recipes_checks', 9, 1),
    ('match-two', 'match_two_checks', 73, 1),
    ('tracker-review', 'tracker_review_checks', 30, 5),
    ('myd-tracker', 'myd_tracker_checks', 17, 1),
    ('myd-flow', 'myd_flow_checks', 135, 1),
    ('myd-columns', 'myd_columns_checks', 14, 10),
    ('myd-review', 'myd_review_checks', 25, 2),
    ('myd-newcomer', 'myd_newcomer_checks', 105, 2),
    ('locate', 'locate_checks', 4, 1),
    ('release-workflow', 'release_workflow_checks', 5, 1),
    ('project', 'project_checks', 13, 2),
    ('whg', 'whg_checks', 42, 1),
    ('scope', 'scope_checks', 44, 1),
    ('quality', 'quality_checks', 4, 1),
    ('chora-seams', 'chora_seams_checks', 71, 11),
    ('iiif', 'iiif_checks', 124, 87),
    ('trace-map', 'trace_map_checks', 22, 31),
    ('trace-workflow', 'trace_workflow_checks', 11, 1),
    ('georef', 'georef_checks', 189, 101),
    ('georef-ux', 'georef_ux_checks', 18, 18),
    ('georef-layout', 'georef_layout_checks', 50, 8),
    ('georef-read', 'georef_read_checks', 17, 21),
    ('georef-flow', 'georef_flow_checks', 25, 14),
    ('georef-geotiff', 'georef_geotiff_checks', 8, 4),
    ('georef-warp', 'georef_warp_checks', 89, 12),
    ('georef-gt', 'georef_gt_checks', 35, 11),
    ('georef-frame', 'georef_frame_checks', 12, 14),
    ('georef-safety', 'georef_safety_checks', 50, 48),
    ('open-map-basemap', 'open_map_basemap_checks', 45, 4),
    ('open-map-compose', 'open_map_compose_checks', 12, 5),
    ('open-map-export', 'open_map_export_checks', 60, 6),
    ('open-map-historical', 'open_map_historical_checks', 24, 1),
    ('open-map-workflow', 'open_map_workflow_checks', 24, 1),
    ('chronos-desktop', 'chronos_desktop_checks', 60, 40),    # Chronos, at two sizes, each in light and dark
    ('chronos-phone', 'chronos_phone_checks', 60, 40),
    ('site-layout', 'site_layout_checks', 5, 25),
    ('dev-server', 'dev_server_checks', 3, 2),
    ('webkit', 'webkit_checks', 60, 15),               # Playwright's WebKit, for what Safari does unlike the others
    # Map your data walked through: a script of its own (e2e/walkthrough.py), which the job with this name in its list runs.
    ('walkthrough', None, 60, 30),
]
WALKTHROUGH = 'walkthrough'
MODES = ('e2e', 'prove-it-fails')
# At least this many checks run in each mode. Raised when it is passed by a good deal; lowered only with checks taken out on purpose.
CHECKS_AT_LEAST = 810

def names(): return [s[0] for s in SECTIONS]
def functions(): return {s[0]: s[1] for s in SECTIONS if s[1]}
def weight(s, mode): return (tuple(s[2:4]) if len(s) >= 4 else DEFAULT)[MODES.index(mode)]

def plan(spec):
    """'e2e:7,prove-it-fails:4' as the matrix of jobs: each section, longest first, to the job with least to do so far."""
    jobs = []
    for part in spec.split(','):
        mode, n = part.split(':'); n = int(n)
        if mode not in MODES or n < 1: raise SystemExit(f'--plan: not a mode and a number of jobs: {part}')
        legs = [[0, []] for _ in range(n)]
        for s in sorted(SECTIONS, key=lambda s: -weight(s, mode)):
            leg = min(legs, key=lambda l: l[0]); leg[0] += weight(s, mode); leg[1].append(s[0])
        jobs += [{'mode': mode, 'leg': i + 1, 'sections': ','.join(l[1]), 'seconds': l[0]} for i, l in enumerate(legs) if l[1]]
    return jobs

def read(source):
    """The source's functions, and the check() and attempt() calls in it: { line: the top-level function it is in }."""
    tree = ast.parse(source); tops = {f.name: f for f in tree.body if isinstance(f, ast.FunctionDef)}; sites = {}
    for name, f in tops.items():
        if name in ('check', 'attempt'): continue
        for c in ast.walk(f):
            if isinstance(c, ast.Call) and isinstance(c.func, ast.Name) and c.func.id in ('check', 'attempt'): sites[c.lineno] = name
    return tops, sites

def not_run(source, reached):
    """The lines of the check() and attempt() calls that were not reached and should have been. A call in an `except` is the same check
    failing where its `try` raised: it need never be reached, and once it is, those of its `try` need not."""
    tops, sites = read(source); calls = lambda nodes: {c.lineno for n in nodes for c in ast.walk(n) if isinstance(c, ast.Call)} & set(sites)
    excused = {line for line, f in sites.items() if f == 'run_section'}          # (its check is that a section did not run to its end)
    for f in tops.values():
        for t in ast.walk(f):
            if isinstance(t, ast.Try) and calls(t.handlers):
                excused |= calls(t.handlers)
                if calls(t.handlers) & set(reached): excused |= calls(t.body + t.orelse)
    return {line: sites[line] for line in sorted(set(sites) - set(reached) - excused)}

def problems_in(source):
    """What is wrong between the source and the list above, in words: nothing, when all is well."""
    tops, sites = read(source); out = []; reached = {}
    def reach(fn, section, seen):
        if fn in seen or fn not in tops: return
        seen.add(fn)
        for n in ast.walk(tops[fn]):
            if isinstance(n, ast.Name) and n.id in tops: reach(n.id, section, seen)
    for name in {n for n in names() if names().count(n) > 1}: out.append(f'the section {name} is listed twice')
    for name, fn in functions().items():
        if fn not in tops: out.append(f'the section {name} is run by {fn}(), which app_test.py does not have'); continue
        seen = set(); reach(fn, name, seen)
        for f in seen: reached.setdefault(f, []).append(name)
    for f in sorted(set(sites.values())):
        if f not in reached and f != 'run_section': out.append(f'{f}() makes checks and no section reaches it: give it a line in SECTIONS (e2e/sections.py)')
    entries = {}
    for name, fn in functions().items():
        if fn in entries: out.append(f'{fn}() is run by two sections: {entries[fn]} and {name}')
        entries[fn] = name
        if len(reached.get(fn, [])) > 1: out.append(f'{fn}() is a section of its own and is called by another too: {", ".join(reached[fn])}')
    return out

def join(records, walked, source):
    """What the jobs of a run recorded, held against the list, the source and each other: (problems, a summary)."""
    out = []; said = []; ran = {}
    for mode in MODES:
        mine = [r for r in records if r['mode'] == mode]
        done = sorted(s for r in mine for s in r['done']); want = sorted(functions())
        for s in sorted(set(want) - set(done)): out.append(f'{mode}: no job ran the section {s} to its end')
        for s in sorted({s for s in done if done.count(s) > 1}): out.append(f'{mode}: the section {s} was run more than once')
        for s in sorted(set(done) - set(want)): out.append(f'{mode}: a section that is not listed was run: {s}')
        ran[mode] = sorted(n for r in mine for n in r['names'])
        for line, f in not_run(source, {l for r in mine for l in r['sites']}).items(): out.append(f'{mode}: the check at line {line} of e2e/app_test.py ({f}) was not run')
        if len(ran[mode]) < CHECKS_AT_LEAST: out.append(f'{mode}: {len(ran[mode])} checks ran, and there were at least {CHECKS_AT_LEAST} (CHECKS_AT_LEAST, e2e/sections.py)')
        if walked.count(mode) != 1: out.append(f'{mode}: the walkthrough was run by {walked.count(mode)} jobs, not one')
        said.append(f'{mode}: {len(ran[mode])} checks in {len(done)} sections, {len(mine)} jobs')
    # Each name as many times as it was run, so that a check run twice counts twice.
    for a, b in (MODES, MODES[::-1]):
        left = list(ran[b])
        for n in ran[a]:
            if n in left: left.remove(n)
            else: out.append(f'only in {a}: {n}')
    if not sum(r['shortened'] for r in records if r['mode'] == 'prove-it-fails'):
        # The shortener's own control (app_test.py, toolless()): it found the page with no tools nowhere, so it is not doing what it says.
        out.append('prove-it-fails: no wait on the page with no tools was cut short in any job: the shortener no longer recognises it')
    return out, said

def main(argv):
    here = pathlib.Path(__file__).resolve().parent; app = here / 'app_test.py'
    option = argv[0] if argv else ''
    if option == '--list':
        for s in SECTIONS: print(f'{s[0]:22}{weight(s, "e2e"):6} s{weight(s, "prove-it-fails"):6} s   {s[1] or "e2e/walkthrough.py"}')
        return 0
    if option.startswith('--plan='): print(json.dumps(plan(option[7:]))); return 0
    if option == '--check':
        bad = problems_in(pathlib.Path(argv[1] if len(argv) > 1 else app).read_text())
        for b in bad: print(b)
        print('SECTIONS:', f'{len(bad)} PROBLEM(S)' if bad else f'every check belongs to one of {len(functions())} sections'); return 1 if bad else 0
    if option.startswith('--join='):
        d = pathlib.Path(option[7:])
        records = [json.loads(p.read_text()) for p in sorted(d.rglob('ran-*.json'))]
        walked = [p.stem[len('walked-'):] for p in sorted(d.rglob('walked-*.txt')) if p.read_text().strip()]
        bad, said = join(records, walked, app.read_text())
        for s in said: print(s)
        for b in bad: print('  ', b)
        print('SAME CHECKS:', f'{len(bad)} PROBLEM(S)' if bad else 'every section and every check ran, in both modes'); return 1 if bad else 0
    print(__doc__); return 2

if __name__ == '__main__': sys.exit(main(sys.argv[1:]))
