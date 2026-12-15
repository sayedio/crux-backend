import type { Request, Response } from 'express';
import { actorFrom } from '@/core/http/actor';
import { sendCreated, sendSuccess } from '@/core/http/response';
import { getValidated } from '@/core/http/validated';
import {
  createTaxonomySchema,
  listTaxonomiesQuerySchema,
  taxonomyIdParams,
  updateTaxonomySchema,
} from '@/shared';
import { taxonomyService } from './taxonomy.service';

export const taxonomyController = {
  async list(req: Request, res: Response) {
    const query = getValidated(req, 'query', listTaxonomiesQuerySchema);
    sendSuccess(res, { message: 'Taxonomies retrieved', data: await taxonomyService.list(query) });
  },

  async create(req: Request, res: Response) {
    const body = getValidated(req, 'body', createTaxonomySchema);
    const taxonomy = await taxonomyService.create(body, actorFrom(req));
    sendCreated(res, {
      message: 'Taxonomy created',
      data: taxonomy,
      location: `/api/v1/taxonomies/${taxonomy.id}`,
    });
  },

  async update(req: Request, res: Response) {
    const { taxonomyId } = getValidated(req, 'params', taxonomyIdParams);
    const body = getValidated(req, 'body', updateTaxonomySchema);
    const data = await taxonomyService.update(taxonomyId, body, actorFrom(req));
    sendSuccess(res, { message: 'Taxonomy updated', data });
  },

  async remove(req: Request, res: Response) {
    const { taxonomyId } = getValidated(req, 'params', taxonomyIdParams);
    await taxonomyService.remove(taxonomyId, actorFrom(req));
    sendSuccess(res, { message: 'Taxonomy deleted' });
  },
};
