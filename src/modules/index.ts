import { Router } from 'express';

export interface ModuleDefinition {
  path: `/${string}`;
  router: Router;
}

/** Adding a feature = new module folder + one line here. */
const modules: ModuleDefinition[] = [];

export const apiRouter = Router();
for (const m of modules) apiRouter.use(m.path, m.router);
