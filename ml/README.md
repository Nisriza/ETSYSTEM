# ETS ML Training & Prediction

| Where | What is inside |
|---|---|
| `ml/dataset` | the data only: one file per year, `ets_YYYY.csv` |
| `ml/START_TRAINING.py` | all the training code, in one file |
| `ml/output` | the results only |

## Train a new model

1. Run **`ml/START_TRAINING.py`**. This is the only file to run. It copies new data from GitHub first.
2. Press Enter to use every year, or type the years, for example `2025 2026`.
3. Wait a few minutes. The window shows three parts:

| Part | What it does |
|---|---|
| 1. Cleaning | removes bad and repeated rows |
| 2. Training | trains the Random Forest and measures MAE, RMSE and R2 |
| 3. Result | tries one prediction and makes `ml/output/ets_model.zip` |

4. On the website, log in as admin, open **Data & Model** and upload `ets_model.zip`.
5. The website uses the new model after about 1 to 2 minutes.

If a file has many bad rows, or training fails, no `ets_model.zip` is made and the website keeps the old model.

## Newer data counts more

Train times and passenger numbers change over the years. The model learns from every year, but a row that is 120 days older counts half as much.
So a prediction follows the present timetable, and old rows matter mostly for routes with little new data.

## Level for one date

Besides one route at one hour, the training also predicts the total of all ETS trains for each of the 90 days after the last date in the data.
Low, Medium, High and Very High split the newest 120 days into four equal parts, so the level means "busy compared with recent days".
Every training tests this four times: it hides 90 days, predicts them, and compares. 
The daily model also knows Malaysian public holidays: how many days each date is from the nearest holiday and from the nearest big festival (Hari Raya, Chinese New Year, Deepavali).
Every training reads them from Google's public "Holidays in Malaysia" calendar and saves them in `ml/holidays.csv`, which is used when there is no internet. Holidays only in states without ETS are left out.

For one route at one hour, the training learns how much busier trains are around a holiday (1.2 = 20% more people), compared with the same route, weekday and hour on other days.
The website multiplies the prediction by this number. It reads the holiday dates from Google Calendar every 6 hours, so a moved holiday needs no new training. Holidays added by the admin count too.
To move the 90 days forward, add newer data and train again.

## Add historical data

On the website, open **Data & Model** and upload CSV files. The first line must be `date,time,origin,destination,ridership`.
Rows from 2027 go to `ets_2027.csv`. Old rows stay. If a row repeats an old date, hour and route, the new number is used.
The predictions change only after a new model is trained and uploaded.

Uploading needs `GITHUB_TRAINING_TOKEN` in the Vercel settings (see `.env.example`).

## Files the website uses

These are inside `ets_model.zip`. The website puts them in place after the upload.

- `ml/output/model_forest.bin.gz`, `ml/output/model_columns.json` - the trained model
- `ml/output/route_coverage.json` - routes the model knows
- `model_metadata.json` - scores shown on the admin page, and the level of each of the next 90 days
- `ml/output/predictions_by_date.csv` - actual and predicted passengers for each date, then the next 90 days. The admin downloads a short version: one line per date from 1 Jan to 31 Dec, the average of all years
- `src/data/holidayEffect.json` - how much busier trains are around holidays
- `src/data/routeFacts.json` - recent train hours and popular routes

## Data separation
- Historical ridership: `ml/dataset/ets_YYYY.csv`. Changed only by admin uploads, never by searches or predictions.
- Processed training dataset: generated from historical CSVs only.
- User searches: stored in `RouteSearches`, not training data.
- Predictions users asked for: stored in `PredictionResults`, never actual ridership.
