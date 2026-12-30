/**
 * The station list and the historical dataset spell a few stations differently.
 * Without this map those stations look like they have no past data at all.
 * Left: name shown on the website. Right: name used in ml/dataset/ets_*.csv.
 * Keep in step with STATION_ALIASES in api/predict.py.
 */
const DATASET_NAME: Record<string, string> = {
  'Tanjung Malim': 'Tanjong Malim',
  'Bandar Tasik Selatan': 'Bandar Tasek Selatan',
  Tampin: 'Pulau Sebang (Tampin)',
  'Pulau Sebang/Tampin': 'Pulau Sebang (Tampin)',
};

export function toDatasetStation(name: string): string {
  const trimmed = String(name || '').trim();
  return DATASET_NAME[trimmed] ?? trimmed;
}
