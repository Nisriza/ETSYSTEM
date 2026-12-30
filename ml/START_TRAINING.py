"""START HERE to train a new model. Run this file only.

    PART 1  Cleaning   ml/train/part1_cleaning.py   removes bad rows
    PART 2  Training   ml/train/part2_training.py   Random Forest and its scores
    PART 3  Result     ml/train/part3_result.py     makes ml/output/ets_model.zip

Then upload ets_model.zip on the website: Admin > Data & Model.
"""
import os
import re
import subprocess
import sys

ML_DIR = os.path.dirname(os.path.abspath(__file__))
DATASET_DIR = os.path.join(ML_DIR, 'dataset')
sys.path.insert(0, os.path.join(ML_DIR, 'train'))


def title(text):
    print(f'\n{"=" * 50}\n  {text}\n{"=" * 50}', flush=True)


def ask(question):
    try:
        return input(question)
    except EOFError:  # nobody can answer here
        return ''


def git(*args):
    return subprocess.run(['git', *args], cwd=os.path.dirname(ML_DIR), capture_output=True)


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
        name, newest = os.path.basename(path), info.split()[2]
        local = os.path.join(DATASET_DIR, name)
        if not re.fullmatch(r'ets_\d{4}\.csv', name):
            continue
        if os.path.exists(local):
            mine = git('hash-object', path).stdout.decode().strip()
            if mine == newest:
                continue
            # Git does not know this version, so it was changed on this computer.
            if git('cat-file', '-e', mine).returncode:
                print(f'{name}: changed on this computer, so your copy is used.')
                continue
        with open(local, 'wb') as handle:
            handle.write(git('cat-file', 'blob', newest).stdout)
        print(f'{name}: new data copied from GitHub.')


def choose_files(years):
    names = sorted(name for name in os.listdir(DATASET_DIR) if re.fullmatch(r'ets_\d{4}\.csv', name))
    print('Data files:', ', '.join(name[4:8] for name in names))
    if not years:
        years = ask('Press Enter to use ALL years, or type the years (example: 2025 2026): ').replace(',', ' ').split()
    chosen = [f'ets_{year}.csv' for year in years]
    missing = [name for name in chosen if name not in names]
    if missing:
        sys.exit(f'Not found in ml/dataset: {", ".join(missing)}')
    return chosen or names


def main():
    try:
        import part1_cleaning
        import part2_training
        import part3_result
    except ModuleNotFoundError as error:
        sys.exit(f'{error}\nRun this once, then start again:\n'
                 f'"{sys.executable}" -m pip install -r "{os.path.join(ML_DIR, "requirements.txt")}"')

    title('PART 1 - CLEANING')
    get_new_data()
    files = choose_files(sys.argv[1:])
    all_rows, rows, summary = part1_cleaning.run(files)

    title('PART 2 - TRAINING')
    print('This takes a few minutes. Do not close this window.')
    model = part2_training.run(rows)

    title('PART 3 - RESULT')
    result = part3_result.run(model, all_rows, rows, summary)

    scores = model['scores']
    print(f'Rows used : {scores["totalRecords"]:,}')
    print(f'MAE       : {scores["mae"]}   (average mistake, in passengers)')
    print(f'RMSE      : {scores["rmse"]}')
    print(f'R2        : {scores["r2"]}   (1.0 is perfect)')
    daily = scores['daily']
    print(f'\nLevel for each date: {daily["forecast"][0]["date"]} to {daily["forecast"][-1]["date"]}')
    if daily['percentOff'] is not None:
        print(f'Daily totals are off by about {daily["percentOff"]}%. '
              f'Same level {daily["sameLevel"]:.0f}%, same or next level {daily["nearLevel"]:.0f}%.')
    print(f'\nDONE. Upload this file on the website (Admin > Data & Model):\n{result}')


if __name__ == '__main__':
    sys.stdout.reconfigure(line_buffering=True)  # show every line at once
    try:
        main()
    except SystemExit as stop:
        if stop.code:
            print(f'\nSTOPPED: {stop.code}\nNo new model was made.')
        ask('\nPress Enter to close.')
        sys.exit(1 if stop.code else 0)
    ask('\nPress Enter to close.')
