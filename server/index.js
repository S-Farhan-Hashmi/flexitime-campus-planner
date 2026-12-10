import { app } from './app.js';
import { pool } from './db.js';
import { migrate } from './migrate.js';
import { runSeed } from './seed/run.js';

const port = Number(process.env.PORT || 8000);
await migrate();
await runSeed();
const server = app.listen(port, '0.0.0.0', () => console.log(`FlexiTime listening on ${port}`));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(async () => { await pool.end(); process.exit(0); }));
