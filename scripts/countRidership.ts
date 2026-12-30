/** Runs in the Vercel build: counts the data files once for the operator pages. */
import fs from 'fs';
import { COUNTED_FILE, countRidership } from '../src/lib/pastRidership.ts';

const data = await countRidership();
const months = Object.keys(data).sort();
if (!months.length) throw new Error('No data found in ml/dataset.');
fs.writeFileSync(COUNTED_FILE, JSON.stringify(data));
console.log(`${COUNTED_FILE}: ${months.length} months, ${months[0]} to ${months[months.length - 1]}`);
