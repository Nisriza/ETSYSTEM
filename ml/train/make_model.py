"""Train a new model on this computer, in three parts.

    PART 1  Cleaning   clean_data.py
    PART 2  Training   train.py
    PART 3  Result     ml/output/ets_model.zip, to upload on the admin page

Usage:  double-click TRAIN_MODEL.bat
        python ml/train/make_model.py                all files
        python ml/train/make_model.py 2025 2026      only these years
"""
import csv
import json
import os
import re
import subprocess
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATASET_DIR = os.path.join(ROOT, 'ml', 'dataset')
OUTPUT_DIR = os.path.join(ROOT, 'ml', 'output')
RESULT = os.path.join(OUTPUT_DIR, 'ets_model.zip')

# Everything the website needs. Keep in step with src/lib/modelPackage.ts.
PACKAGE = [
    'ml/output/model_forest.bin.gz',
    'ml/output/model_columns.json',
    'ml/output/route_coverage.json',
    'ml/output/cleaning_summary.csv',
    'ml/output/predictions_by_date.csv',
    'model_metadata.json',
    'src/data/routeFacts.json',
]


def title(text):
    print(f'\n{"=" * 50}\n  {text}\n{"=" * 50}', flush=True)


def git(*args):
    return subprocess.run(['git', *args], cwd=ROOT, capture_output=True)


def get_new_data():
    """Copy new ets_YYYY.csv files from GitHub. A file you changed yourself stays."""
    try:
        if git('fetch', '-q', 'origin', 'main').returncode:
            raise OSError
        listing = git('ls-tree', 'origin/main', 'ml/dataset/').stdout.decode()
    except OSError:
        print('GitHub cannot be reached. Using the files on this computer.')
        return
    for line in listing.splitlines():
        info, path = line.split('\t')
        newest = info.split()[2]
        local = os.path.join(ROOT, path)
        if not re.search(r'/ets_\d{4}\.csv$', path):
            continue
        if os.path.exists(local):
            mine = git('hash-object', path).stdout.decode().strip()
            if mine == newest:
                continue
            # Git does not know this version, so it was changed on this computer.
            if git('cat-file', '-e', mine).returncode:
                print(f'{os.path.basename(path)}: changed on this computer, so your copy is used.')
                continue
        with open(local, 'wb') as handle:
            handle.write(git('cat-file', 'blob', newest).stdout)
        print(f'{os.path.basename(path)}: new data copied from GitHub.')


def choose_files(years):
    names = sorted(name for name in os.listdir(DATASET_DIR) if re.fullmatch(r'ets_\d{4}\.csv', name))
    print('Data files:', ', '.join(name[4:8] for name in names))
    if not years and sys.stdin.isatty():
        try:
            answer = input('Press Enter to use ALL years, or type the years (example: 2025 2026): ')
        except EOFError:  # nobody can answer here, so use all years
            answer = ''
        years = answer.replace(',', ' ').split()
    chosen = [f'ets_{year}.csv' for year in years]
    missing = [name for name in chosen if name not in names]
    if missing:
        sys.exit(f'Not found in ml/dataset: {", ".join(missing)}')
    return chosen or names


def run(script, *args, **options):
    result = subprocess.run([sys.executable, os.path.join(ROOT, 'ml', *script.split('/')), *args], cwd=ROOT, **options)
    if result.returncode:
        sys.exit('\nStopped because of the problem above. No new model was made.')
    return result


def main():
    sys.stdout.reconfigure(line_buffering=True)  # show every line at once
    if os.path.exists(RESULT):
        os.remove(RESULT)  # an old result must not be uploaded by mistake

    title('PART 1 - CLEANING')
    get_new_data()
    files = choose_files(sys.argv[1:])
    run('train/clean_data.py', *files, stdout=subprocess.DEVNULL)
    print(f'\n{"File":<15}{"Rows":>12}{"Removed":>10}')
    with open(os.path.join(OUTPUT_DIR, 'cleaning_summary.csv'), encoding='utf-8') as handle:
        for row in csv.DictReader(handle):
            if row['used_in_training'] == 'yes':
                print(f'{row["file"]:<15}{int(row["clean_rows"]):>12,}{int(row["original_rows"]) - int(row["clean_rows"]):>10,}')

    title('PART 2 - TRAINING')
    print('This takes about 5 minutes. Do not close this window.')
    run('train/train.py', os.path.join(OUTPUT_DIR, 'ets_cleaned.csv'), stdout=subprocess.DEVNULL)

    title('PART 3 - RESULT')
    with open(os.path.join(OUTPUT_DIR, 'route_coverage.json'), encoding='utf-8') as handle:
        route = json.load(handle)['routes'][0]
    test = run('predict.py', route["origin"], route["destination"], '2027-01-08', '09:00', '0', stdout=subprocess.PIPE)
    if not json.loads(test.stdout).get('supported'):
        sys.exit('The new model could not make a prediction, so nothing was saved.')
    with open(os.path.join(ROOT, 'model_metadata.json'), encoding='utf-8') as handle:
        scores = json.load(handle)
    with zipfile.ZipFile(RESULT, 'w', zipfile.ZIP_DEFLATED) as package:
        for path in PACKAGE:
            package.write(os.path.join(ROOT, path), os.path.basename(path))

    print(f'Rows used : {scores["totalRecords"]:,}')
    print(f'MAE       : {scores["mae"]}   (average mistake, in passengers)')
    print(f'RMSE      : {scores["rmse"]}')
    print(f'R2        : {scores["r2"]}   (1.0 is perfect)')
    print(f'\nDONE. Upload this file on the admin page:\n{RESULT}')
    if sys.stdin.isatty() and os.name == 'nt':
        subprocess.run(['explorer', '/select,', RESULT])


if __name__ == '__main__':
    main()
