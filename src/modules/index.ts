import { Router } from 'express';
import { analyticsRoutes } from './analytics';
import { auditRoutes } from './audit';
import { authRoutes } from './auth';
import { doctorRoutes, setLinkedDoctorIdsProvider } from './doctors';
import { patientRepository, patientRoutes } from './patients';
import { registerTaxonomyUsage, taxonomyRoutes } from './taxonomies';
import { userRoutes } from './users';

export interface ModuleDefinition {
  path: `/${string}`;
  router: Router;
}

/** Adding a feature = new module folder + one line here. */
export const modules: ModuleDefinition[] = [
  { path: '/auth', router: authRoutes },
  { path: '/users', router: userRoutes },
  { path: '/taxonomies', router: taxonomyRoutes },
  { path: '/doctors', router: doctorRoutes },
  { path: '/patients', router: patientRoutes },
  { path: '/analytics', router: analyticsRoutes },
  { path: '/audit-logs', router: auditRoutes },
];

// Cross-module wiring (kept here so doctors/taxonomies never import patients directly).
setLinkedDoctorIdsProvider((patientId) => patientRepository.findDoctorIds(patientId));
registerTaxonomyUsage('CONDITION', (key) => patientRepository.countByCondition(key));

export const apiRouter = Router();
for (const m of modules) apiRouter.use(m.path, m.router);
