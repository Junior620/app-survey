/** Applies the migrations and the fictional seed to the local test database (see db.ts). */
import { prepareDatabase } from './db';

prepareDatabase().then(
  () => console.log('Base de test locale prête.'),
  (error: Error & { where?: string; position?: string }) => {
    console.error('Échec :', error.message, error.where ?? '', error.position ?? '');
    process.exit(1);
  }
);
