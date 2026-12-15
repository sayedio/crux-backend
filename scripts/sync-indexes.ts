/**
 * Creates every declared index (`createIndexes`). With `--sync` it also DROPS indexes that are not declared
 * in code (`syncIndexes`) and prints the difference first; in production that needs `--yes`.
 *
 *   npm run db:indexes
 *   npm run db:indexes -- --sync [--yes]
 */
import { isProduction } from '../src/config/env';
import { connectDb, disconnectDb } from '../src/core/db/connection';
import { allModels } from '../src/core/db/models';

const sync = process.argv.includes('--sync');
const yes = process.argv.includes('--yes');

async function main(): Promise<void> {
  await connectDb();
  const models = allModels();

  if (sync) {
    if (isProduction && !yes) {
      console.error('Refusing to drop indexes in production without --yes.');
      process.exit(1);
    }
    for (const model of models) {
      const diff = await model.diffIndexes();
      console.log(
        `${model.collection.name}: create [${diff.toCreate.map((i) => i['name']).join(', ')}] drop [${diff.toDrop.join(', ')}]`,
      );
      await model.syncIndexes();
    }
  } else {
    await Promise.all(models.map((m) => m.createIndexes()));
  }

  for (const model of models) {
    const indexes = await model.collection.indexes();
    console.log(`${model.collection.name}: ${indexes.map((i) => i.name).join(', ')}`);
  }
}

main()
  .catch((err: unknown) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => disconnectDb());
