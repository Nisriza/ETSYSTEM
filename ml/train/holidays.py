"""Malaysian public holidays for the daily model, from Google's public calendar.

Google keeps only a few past years, so every date is also saved in
ml/holidays.csv. Without internet, the training uses that file.
"""
import os
import re
import urllib.request

import numpy as np
import pandas as pd

SAVED = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'holidays.csv')
CALENDAR = 'https://calendar.google.com/calendar/ical/en.malaysia%23holiday%40group.v.calendar.google.com/public/basic.ics'

# States with an ETS station. A holiday only in other states (Sabah, Kelantan...) is not used.
ETS_STATES = re.compile('Johor|Kedah|Kuala Lumpur|Malacca|Negeri Sembilan|Penang|Perak|Perlis|Selangor')
# Many people travel home for these, so the model looks further around them.
FESTIVALS = 'Hari Raya|Chinese New Year|Diwali|Deepavali'
NEAR_HOLIDAY = 7    # days
NEAR_FESTIVAL = 10  # days
SHOW_NEAR = 2       # the website names a holiday this many days away


def read_google():
    with urllib.request.urlopen(CALENDAR, timeout=20) as answer:
        text = re.sub(r'\r?\n[ \t]', '', answer.read().decode('utf-8'))
    rows = []
    for event in text.split('BEGIN:VEVENT')[1:]:
        def field(name):
            found = re.search(rf'^{name}[^:\r\n]*:(.*)$', event, re.MULTILINE)
            return re.sub(r'\\([,;\\])', r'\1', found[1].strip()) if found else ''
        about = field('DESCRIPTION')
        # Valentine's Day and similar are "Observance", not a public holiday.
        if not about.startswith('Public holiday') or (' in ' in about and not ETS_STATES.search(about)):
            continue
        name = re.sub(r'\s*\((?:regional holiday|tentative)\)', '', field('SUMMARY'))
        rows.append((pd.to_datetime(field('DTSTART')[:8], format='%Y%m%d').strftime('%Y-%m-%d'), name))
    if not rows:
        raise ValueError('the calendar is empty')
    return pd.DataFrame(rows, columns=['date', 'name'])


def load_holidays():
    """Table with date and name, oldest first."""
    saved = pd.read_csv(SAVED, dtype=str) if os.path.exists(SAVED) else None
    try:
        table = read_google()
    except (OSError, ValueError) as error:
        if saved is None:
            raise SystemExit(f'Google Calendar cannot be read ({error}) and ml/holidays.csv is missing.')
        print('Google Calendar cannot be read. Using the holidays saved in ml/holidays.csv.')
        return saved
    if saved is not None:  # keep the years that Google has removed
        table = pd.concat([saved[~saved['date'].str[:4].isin(table['date'].str[:4])], table])
    table = table.drop_duplicates().sort_values(['date', 'name'], ignore_index=True)
    table.to_csv(SAVED, index=False, lineterminator='\n')
    return table


def days_around(dates, holidays, most):
    """Days until the next holiday and since the last one. `most` means that far or further."""
    days = pd.to_datetime(pd.Series(dates)).to_numpy().astype('datetime64[D]')
    known = np.unique(pd.to_datetime(holidays).to_numpy().astype('datetime64[D]'))
    far = np.timedelta64(most, 'D')
    known = np.concatenate([[days.min() - far], known, [days.max() + far]])
    known.sort()
    until = known[np.searchsorted(known, days)] - days
    since = days - known[np.searchsorted(known, days, side='right') - 1]
    return np.minimum(until, far).astype(int), np.minimum(since, far).astype(int)


def holiday_features(dates, holidays):
    until, since = days_around(dates, holidays['date'], NEAR_HOLIDAY)
    festivals = holidays.loc[holidays['name'].str.contains(FESTIVALS), 'date']
    festival_until, festival_since = days_around(dates, festivals, NEAR_FESTIVAL)
    return {
        'is_holiday': (until == 0).astype(int),
        'days_to_holiday': until,
        'days_since_holiday': since,
        'days_to_festival': festival_until,
        'days_since_festival': festival_since,
    }


def nearest_holiday(date, holidays):
    """The holiday on this date or at most SHOW_NEAR days away, for the website."""
    away = (pd.to_datetime(holidays['date']) - pd.Timestamp(date)).dt.days.abs()
    if away.min() > SHOW_NEAR:
        return None
    day = holidays.loc[away.idxmin(), 'date']
    return {'date': day, 'name': ' / '.join(holidays.loc[holidays['date'] == day, 'name'])}
