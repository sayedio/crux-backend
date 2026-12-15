import { Router } from 'express';
import { authRoutes } from './auth';
import { doctorRoutes } from './doctors';
import { taxonomyRoutes } from './taxonomies';
import { userRoutes } from './users';

export interface ModuleDefinition {
  path: `/${string}`;
  router: Router;
}

/** Adding a feature = new module folder + one line here. */
const modules: ModuleDefinition[] = [
  { path: '/auth', router: authRoutes },
  { path: '/users', router: userRoutes },
  { path: '/taxonomies', router: taxonomyRoutes },
  { path: '/doctors', router: doctorRoutes },
];

export const apiRouter = Router();
for (const m of modules) apiRouter.use(m.path, m.router);
