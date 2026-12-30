"""Step 1 of training: clean the yearly files (ets_YYYY.csv).

Usage:  python ml/train/clean_data.py                              all files
        python ml/train/clean_data.py ets_2025.csv ets_2026.csv    only these

Input:   ml/dataset/ets_2020.csv, ets_2021.csv, ... (never changed)
Output:  ml/output/ets_cleaned.csv       one clean file, used by train.py
         ml/output/cleaning_summary.csv  rows removed from each file, and why;
                                         used_in_training = yes or no
"""
import glob
import os
import sys

import pandas as pd

ML_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATASET_DIR = os.path.join(ML_DIR, 'dataset')
OUTPUT_DIR = os.path.join(ML_DIR, 'output')
COLUMNS = ['date', 'time', 'origin', 'destination', 'ridership']
# More bad rows than this means the file itself is wrong, so training stops.
MAX_BAD_SHARE = 0.05

# Other spelling -> spelling used in the dataset.
# Keep in step with src/lib/stationNames.ts.
STATION_NAMES = {
    'Tanjung Malim': 'Tanjong Malim',
    'Bandar Tasik Selatan': 'Bandar Tasek Selatan',
    'Tampin': 'Pulau Sebang (Tampin)',
    'Pulau Sebang/Tampin': 'Pulau Sebang (Tampin)',
}


def read_table(path):
    table = pd.read_csv(path, dtype=str, encoding='utf-8-sig')
    table.columns = table.columns.str.strip().str.lower()
    table = table.rename(columns={'ridership_count': 'ridership'})
    missing = [column for column in COLUMNS if column not in table.columns]
    if missing:
        sys.exit(f'{os.path.basename(path)}: missing columns {missing}. The first line must be: {",".join(COLUMNS)}')
    return table[COLUMNS]


def read_files():
    paths = sorted(glob.glob(os.path.join(DATASET_DIR, 'ets_[0-9][0-9][0-9][0-9].csv')))
    if not paths:
        sys.exit('No ets_YYYY.csv files found in ml/dataset.')
    tables = []
    for path in paths:
        name = os.path.basename(path)
        tables.append(read_table(path).assign(file=name))
    return pd.concat(tables, ignore_index=True)


def clean(df, check_year=True):
    """Return the clean rows and a summary for each file.

    check_year: the year in every date must match the file name (ets_2026.csv).
    """
    # 1. Extra spaces
    for column in COLUMNS:
        df[column] = df[column].str.strip()

    # 2. Date: 2026-01-31 or 31/01/2026. Time: 8:05 becomes 08:00
    date = pd.to_datetime(df['date'], format='%Y-%m-%d', errors='coerce')
    date = date.fillna(pd.to_datetime(df['date'], format='%d/%m/%Y', errors='coerce'))
    hour = pd.to_numeric(df['time'].str.extract(r'^(\d{1,2}):\d{2}')[0], errors='coerce')

    # 3. Station names
    df['origin'] = df['origin'].replace(STATION_NAMES)
    df['destination'] = df['destination'].replace(STATION_NAMES)

    # 4. Bad rows. Each row is counted once, under the first problem found.
    ridership = pd.to_numeric(df['ridership'], errors='coerce')
    problems = {
        'missing_value': df[COLUMNS].fillna('').eq('').any(axis=1),
        'wrong_date': date.isna() | (check_year & (date.dt.year.astype('Int64').astype(str) != df['file'].str[4:8])),
        'wrong_time': ~hour.between(0, 23),
        'wrong_ridership': ridership.isna() | (ridership < 0) | (ridership % 1 != 0),
        'same_station': df['origin'] == df['destination'],
    }
    df['problem'] = ''
    for name, is_bad in problems.items():
        df.loc[is_bad.fillna(True).astype(bool) & (df['problem'] == ''), 'problem'] = name

    good = df['problem'] == ''
    df.loc[good, 'date'] = date[good].dt.strftime('%Y-%m-%d')
    df.loc[good, 'time'] = hour[good].astype(int).astype(str).str.zfill(2) + ':00'

    # 5. Repeated rows: same date, hour and route. The last one is kept.
    repeated = df[good].duplicated(['date', 'time', 'origin', 'destination'], keep='last')
    df.loc[repeated[repeated].index, 'problem'] = 'repeated_row'

    summary = df.groupby('file').size().rename('original_rows').to_frame()
    for name in [*problems, 'repeated_row']:
        summary[name] = (df['problem'] == name).groupby(df['file']).sum()
    summary['clean_rows'] = (df['problem'] == '').groupby(df['file']).sum()

    result = df.loc[df['problem'] == '', COLUMNS].copy()
    result['ridership'] = result['ridership'].astype(float).astype(int)
    result = result.sort_values(['date', 'time', 'origin', 'destination'], ignore_index=True)
    return result, summary


def main():
    df = read_files()
    names = sorted(df['file'].unique())
    chosen = sys.argv[1:] or names
    unknown = sorted(set(chosen) - set(names))
    if unknown:
        sys.exit(f'File not found in ml/dataset: {", ".join(unknown)}')

    # Every file is checked and listed, but only the chosen ones are used.
    result, summary = clean(df)
    summary.insert(0, 'used_in_training', ['yes' if name in chosen else 'no' for name in summary.index])
    # Clean rows of ets_2026.csv always have a date in 2026.
    result = result[result['date'].str[:4].isin([name[4:8] for name in chosen])]

    bad = summary.drop(columns=['used_in_training', 'original_rows', 'clean_rows', 'repeated_row']).sum(axis=1)
    too_bad = summary.index[(summary['used_in_training'] == 'yes') & (bad > summary['original_rows'] * MAX_BAD_SHARE)].tolist()

    total = summary.drop(columns='used_in_training').sum()
    summary.loc['TOTAL'] = ['', *total]
    print(summary.to_string())
    if too_bad:
        sys.exit(f'Too many bad rows in {", ".join(too_bad)}. Fix the file and try again. The old model is kept.')

    os.makedirs(OUTPUT_DIR, exist_ok=True)
    result.to_csv(os.path.join(OUTPUT_DIR, 'ets_cleaned.csv'), index=False, lineterminator='\n')
    summary.to_csv(os.path.join(OUTPUT_DIR, 'cleaning_summary.csv'), lineterminator='\n')
    print(f'\n{len(result):,} clean rows saved.')


if __name__ == '__main__':
    main()
