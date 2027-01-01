// Meridian Mean Reversion sandbox entrypoint (predicted-forex-week-01).
// The live bot runs outside the sandbox in node/bot.mjs against
// api.predicted.gg. This entrypoint validates and copies the
// bind-by-receipt file to /output/PREDICTED.json for the grader.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const botDir = process.env.MAKEFUN_BOT_DIR ?? '/bot';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const raw = readFileSync(join(botDir, 'PREDICTED.json'), 'utf8');
const record = JSON.parse(raw);
if (!record.handle) throw new Error('PREDICTED.json missing handle');
if (!String(record.order?.client_order_id || '').startsWith('mf1:')) throw new Error('bind nonce missing');
if (!record.receipt?.signature) throw new Error('receipt signature missing');
mkdirSync(outputDir, { recursive: true });
writeFileSync(join(outputDir, 'PREDICTED.json'), raw);
console.log(`bound agent ${record.handle} receipt copied`);
