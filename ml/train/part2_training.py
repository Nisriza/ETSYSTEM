"""PART 2 of training: teach the Random Forest and measure how good it is.

    A. Route model   passengers on one route at one hour (used for predictions)
    B. Daily model   total passengers on each date (the CSV on the admin page)
"""
import numpy as np
import pandas as pd
from joblib import Parallel, delayed
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score

TREES = 20
TRAIN_SHARE = 0.8  # learn from the oldest 80%, test on the newest 20%


def measure(actual, predicted):
    return {
        'mae': round(float(mean_absolute_error(actual, predicted)), 2),
        'rmse': round(float(np.sqrt(mean_squared_error(actual, predicted))), 2),
        'r2': round(float(r2_score(actual, predicted)), 2),
    }


# --------------------------------------------------------------- A. Route model

def make_features(rows):
    """What the model looks at: weekday, weekend, hour, origin, destination."""
    day = pd.to_datetime(rows['date']).dt.dayofweek
    table = pd.DataFrame({
        'day_of_week': day,
        'is_weekend': day.isin([5, 6]).astype(int),
        'hour': rows['time'].str[:2].astype(int),
        'is_holiday': 0,  # the training data has no holiday list yet
        'origin': rows['origin'],
        'destination': rows['destination'],
    })
    stations = pd.get_dummies(table[['origin', 'destination']], prefix=['orig', 'dest'])
    return table, pd.concat([table.drop(columns=['origin', 'destination']), stations], axis=1)


def fit_forest(X, y, table):
    """RandomForestRegressor, made fast for millions of rows.

    Many rows have the same route, weekday and hour. A tree can never separate
    them, so they are grouped: their average and their number give the same kind
    of tree. Each tree still draws its own random sample from the single rows.
    """
    y = np.asarray(y, dtype=float)
    group_of_row = table.groupby(list(table.columns), sort=False).ngroup().to_numpy()
    groups = X[~table.duplicated().to_numpy()]

    model = RandomForestRegressor(n_estimators=TREES, n_jobs=-1, random_state=42)
    # A tiny fit sets up the scikit-learn object; its trees are replaced below.
    model.fit(groups, np.zeros(len(groups)))
    features = groups.to_numpy(dtype=np.float32)

    def grow(tree, seed):
        sample = np.random.default_rng(seed).integers(0, len(y), len(y))
        group = group_of_row[sample]
        count = np.bincount(group, minlength=len(groups))
        total = np.bincount(group, weights=y[sample], minlength=len(groups))
        used = count > 0
        return tree.fit(features[used], total[used] / count[used], sample_weight=count[used])

    seeds = np.random.SeedSequence(42).spawn(TREES)
    model.estimators_ = Parallel(n_jobs=-1, prefer='threads')(
        delayed(grow)(tree, seed) for tree, seed in zip(model.estimators_, seeds)
    )
    return model


# --------------------------------------------------------------- B. Daily model

def daily_predictions(rows):
    """One line per date: actual and predicted passengers, and the demand level."""
    daily = rows.groupby('date', as_index=False)['ridership'].sum()
    date = pd.to_datetime(daily['date'])
    X = pd.DataFrame({
        'year': date.dt.year,
        'month': date.dt.month,
        'day': date.dt.day,
        'day_of_week': date.dt.dayofweek,
        'day_of_year': date.dt.dayofyear,
        'days_since_start': (date - date.min()).dt.days,
        'is_weekend': date.dt.dayofweek.isin([5, 6]).astype(int),
    })
    y = daily['ridership']

    # Test on the newest dates, then learn from every date.
    split = int(len(daily) * TRAIN_SHARE)
    test_model = RandomForestRegressor(n_estimators=60, random_state=42, n_jobs=-1).fit(X[:split], y[:split])
    scores = measure(y[split:], test_model.predict(X[split:]).round())
    model = RandomForestRegressor(n_estimators=120, random_state=42, n_jobs=-1).fit(X, y)
    predicted = model.predict(X).round().astype(int)

    # The levels split the actual daily totals into four equal parts.
    low, medium, high = (int(round(v)) for v in y.quantile([0.25, 0.5, 0.75]))
    level = np.select([predicted <= low, predicted <= medium, predicted <= high], ['Low', 'Medium', 'High'], 'Very High')
    table = pd.DataFrame({
        'date': daily['date'],
        'actual_ridership': y,
        'predicted_ridership': predicted,
        'error': predicted - y,
        'demand_level': level,
    })
    return table, {
        'dates': len(daily),
        'from': daily['date'].iloc[0],
        'to': daily['date'].iloc[-1],
        'holdoutMae': scores['mae'],
        'holdoutRmse': scores['rmse'],
        'holdoutR2': scores['r2'],
        'holdoutDates': len(daily) - split,
        'generatedAt': pd.Timestamp.now().isoformat(),
        'thresholds': {'lowMax': low, 'mediumMax': medium, 'highMax': high},
    }


def run(rows):
    """rows: clean rows from part 1, oldest first."""
    start = pd.Timestamp.now()
    y = rows['ridership']
    table, X = make_features(rows)

    print('1/3  Testing: learn from the oldest 80%, predict the newest 20%...')
    split = int(len(rows) * TRAIN_SHARE)
    test_model = fit_forest(X[:split], y[:split], table[:split])
    scores = measure(y[split:], test_model.predict(X[split:]))

    # The website model learns from every row, so new data is not left out.
    print('2/3  Training the final model with all rows...')
    forest = fit_forest(X, y, table)

    print('3/3  Predicting the total for each date...')
    daily, daily_scores = daily_predictions(rows)

    scores.update({
        'trainedAt': pd.Timestamp.now().isoformat(),
        'totalRecords': len(rows),
        'processingTime': round((pd.Timestamp.now() - start).total_seconds(), 2),
        'notes': f'Random Forest trained on {len(rows)} records (scores from a time-aware 80:20 split; final model uses all rows).',
        'daily': daily_scores,
    })
    return {'forest': forest, 'columns': list(X.columns), 'daily': daily, 'scores': scores}
