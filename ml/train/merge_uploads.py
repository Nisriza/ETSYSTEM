"""Add the files uploaded on the admin page to the yearly files.

Usage:  python ml/train/merge_uploads.py

ml/uploads/*.csv.gz  ->  ml/train/ets_YYYY.csv, chosen by the year of each row.
If a row repeats an old date, hour and route, the new number is used. The
uploaded file is removed after its rows are saved.
"""
import glob
import os

import pandas as pd

from clean_data import TRAIN_DIR, clean, read_table

UPLOAD_DIR = os.path.join(os.path.dirname(TRAIN_DIR), 'uploads')


def main():
    # The file name starts with the upload time, so the newest is last.
    paths = sorted(glob.glob(os.path.join(UPLOAD_DIR, '*.csv.gz')))
    if not paths:
        print('No uploaded files.')
        return

    tables = [read_table(path).assign(file=os.path.basename(path)) for path in paths]
    new_rows, summary = clean(pd.concat(tables, ignore_index=True), check_year=False)
    print(summary.to_string())

    for year, rows in new_rows.groupby(new_rows['date'].str[:4]):
        path = os.path.join(TRAIN_DIR, f'ets_{year}.csv')
        old = read_table(path).assign(file=os.path.basename(path)) if os.path.exists(path) else None
        rows = rows.astype(str).assign(file=os.path.basename(path))
        merged, _ = clean(pd.concat([old, rows], ignore_index=True))
        merged.to_csv(path, index=False, lineterminator='\n')
        print(f'ets_{year}.csv: {0 if old is None else len(old):,} -> {len(merged):,} rows')

    for path in paths:
        os.remove(path)


if __name__ == '__main__':
    main()
