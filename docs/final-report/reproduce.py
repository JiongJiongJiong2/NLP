"""Audit the archived course results and prepare the read-only classroom replay."""

from hashlib import sha256
import json
import os
from pathlib import Path, PurePosixPath
from shutil import copyfile
import subprocess
import sys
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[2]
if os.name == 'nt':
    # Some versioned artifact paths exceed Windows' legacy 260 character limit.
    windows_path = str(ROOT)
    if windows_path.startswith('\\\\'):
        ROOT = Path('\\\\?\\UNC\\' + windows_path[2:])
    else:
        ROOT = Path('\\\\?\\' + windows_path)
REVIEW = ROOT / '.cache/course-review'
EXPERIMENTS = Path('docs/final-report/experiments')
BUNDLE = ROOT / 'output/course-final-report-and-evidence.zip'
FROZEN_MANIFEST = '1e605707f3ed2f3efc29fafd6195f447e6be8fcc6860c5f0eec13ec7204647f7'


def require(condition, message):
    if not condition:
        raise ValueError(message)


def unpack(archive_path, destination, manifest=False):
    with ZipFile(archive_path) as archive:
        names = archive.namelist()
        require(len(names) == len(set(names)), f'Duplicate ZIP entries in {archive_path.name}')
        for name in names:
            path = PurePosixPath(name)
            require(not path.is_absolute() and '..' not in path.parts and '\\' not in name and ':' not in name,
                    f'Unsafe ZIP path: {name}')
        if manifest:
            hashes = {}
            for line in archive.read('SHA256SUMS.txt').decode('utf-8').splitlines():
                digest, name = line.split('  ', 1)
                require(name not in hashes, f'Duplicate manifest path: {name}')
                hashes[name] = digest
            require(set(names) == set(hashes) | {'SHA256SUMS.txt'}, 'Manifest paths do not match the ZIP')
            for name, digest in hashes.items():
                require(sha256(archive.read(name)).hexdigest() == digest, f'Hash mismatch: {name}')
        archive.extractall(destination)


def recorded(path):
    return json.loads(path.read_bytes())


def recompute(evidence, script, *args):
    command = [sys.executable, '-X', 'utf8', str(evidence / EXPERIMENTS / script), *map(str, args)]
    return json.loads(subprocess.check_output(command, cwd=evidence))


def audit():
    evidence = REVIEW / 'evidence'
    unpack(BUNDLE, evidence, manifest=True)
    reports = evidence / EXPERIMENTS

    original = recompute(evidence, 'run-audit/audit.py')
    require(original == recorded(reports / 'run-audit/results.json'), 'Original midterm results differ')
    repeat_logs = REVIEW / 'midterm-repeat'
    unpack(reports / 'midterm-repeat/evidence.zip', repeat_logs)
    repeat = recompute(evidence, 'midterm-repeat/summarize.py', '--raw', repeat_logs)
    require(repeat == recorded(reports / 'midterm-repeat/results.json'), 'Midterm repeat results differ')

    archive = recompute(evidence, 'final-package/verify.py', '--archive-only')
    expected = recorded(reports / 'final-package/verification.json')
    for field in ('archive', 'assembledPromptMatches', 'promptSha256', 'runId', 'deliverySequence', 'receiptFiles',
                  'requiredFilesInDelivery', 'wordCountsWhitespaceIncludingHeadings', 'modelCalls', 'toolCalls',
                  'elapsedMs', 'plannedSteps', 'completedPlannedSteps', 'rootTaskStatus', 'recordedEvaluation',
                  'deliveryTiming', 'onsiteMemory', 'checkRegistrations'):
        archive_field = archive[field]
        expected_field = expected[field]
        if field == 'archive':
            # The original instructor ZIP is distributed under a portable filename.
            archive_field = {k: v for k, v in archive_field.items() if k != 'name'}
            expected_field = {k: v for k, v in expected_field.items() if k != 'name'}
        require(archive_field == expected_field, f'Classroom record differs: {field}')

    frozen = REVIEW / 'frozen-midterm'
    unpack(reports / 'midterm-repeat/frozen-candidate.zip', frozen)
    manifest = (frozen / 'source-manifest.json').read_bytes()
    require(sha256(manifest).hexdigest() == FROZEN_MANIFEST, 'Frozen source manifest differs')
    sources = json.loads(manifest)['files']
    for name, digest in sources.items():
        require(sha256((frozen / 'workspace' / name).read_bytes()).hexdigest() == digest,
                f'Frozen source differs: {name}')

    run = evidence / 'output/final-report-sources/campus-clinic'
    replay = REVIEW / 'classroom'
    (replay / 'artifacts').mkdir(parents=True, exist_ok=True)
    for name in ('tasks.json', 'report.json', 'events.jsonl'):
        copyfile(run / name, replay / name)
    for name in archive['receiptFiles']:
        copyfile(run / 'submitted' / name, replay / 'artifacts' / name)

    first, again = original['totals'], repeat['totals']
    print(f"Midterm original: {first['stagesWithReceipts']}/{first['rootTasks']} deliveries, "
          f"{first['sceneElapsedMs'] / 1000:.3f} s across scenarios.")
    print(f"Midterm repeat: {again['submitted']}/{again['assigned']} deliveries, "
          f"{sum(run['elapsedSeconds'] for run in repeat['runs']):.3f} s across scenarios.")
    ms = archive['deliveryTiming']['planningToReceiptMs']
    print(f"Classroom Final: {int(archive['rootTaskStatus'] == 'success')}/1 task, "
          f"{len(archive['requiredFilesInDelivery'])}/3 required files, {ms / 1000:.3f} s to delivery.")
    print(f"Frozen midterm source: {len(sources)} verified files. Replay: {replay.relative_to(ROOT).as_posix()}.")


if __name__ == '__main__':
    try:
        audit()
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        sys.exit(f'Course evidence audit failed: {error}')
