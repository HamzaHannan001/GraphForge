import {
  createProjectSchema,
  graphInputSchema,
  idParamSchema,
  projectListQuerySchema,
  updateProjectSchema,
} from '@graphforge/shared';
import type { FastifyInstance } from 'fastify';
import type { Database } from '../../db/client';
import { AppError } from '../../errors';
import { ok, parseInput } from '../../http';
import { analyseValidation } from '../analysis/analysis.service';
import { createGraphVersion } from '../graphs/graphs.repository';
import {
  countProjects,
  createProject,
  deleteProject,
  getProject,
  listProjects,
  updateProject,
} from './projects.repository';

export async function projectRoutes(app: FastifyInstance, options: { db: Database }) {
  const { db } = options;

  app.post('/api/projects', async (request, reply) => {
    const input = parseInput(createProjectSchema, request.body);
    const project = await createProject(db, input);
    return reply.status(201).send(ok(project));
  });

  // One page of projects, newest first; the total is in the X-Total-Count header.
  app.get('/api/projects', async (request, reply) => {
    const page = parseInput(projectListQuerySchema, request.query);
    const [list, total] = await Promise.all([listProjects(db, page), countProjects(db)]);
    reply.header('x-total-count', String(total));
    return ok(list);
  });

  app.get('/api/projects/:id', async (request) => {
    const { id } = parseInput(idParamSchema, request.params);
    const project = await getProject(db, id);
    if (project === null) {
      throw AppError.notFound('Project');
    }
    return ok(project);
  });

  app.patch('/api/projects/:id', async (request) => {
    const { id } = parseInput(idParamSchema, request.params);
    const changes = parseInput(updateProjectSchema, request.body);
    const project = await updateProject(db, id, changes);
    if (project === null) {
      throw AppError.notFound('Project');
    }
    return ok(project);
  });

  // Removes the project and everything stored under it. No undo.
  app.delete('/api/projects/:id', async (request, reply) => {
    const { id } = parseInput(idParamSchema, request.params);
    if (!(await deleteProject(db, id))) {
      throw AppError.notFound('Project');
    }
    return reply.status(204).send();
  });

  // Creates a new, immutable graph version. This is also the import endpoint:
  // the body is the graph JSON document.
  app.post('/api/projects/:id/graphs', async (request, reply) => {
    const { id } = parseInput(idParamSchema, request.params);
    // 1. Shape: the right fields with the right types.
    const graph = parseInput(graphInputSchema, request.body);
    // 2. Structure: unique ids, valid references, no duplicate edges.
    const validation = analyseValidation(graph);
    if (!validation.valid) {
      const total = validation.issues.length;
      throw new AppError(
        422,
        'INVALID_GRAPH',
        `Graph is invalid (${total === 1 ? '1 problem' : `${total} problems`})`,
        validation.issues,
      );
    }
    const version = await createGraphVersion(db, id, graph);
    if (version === null) {
      throw AppError.notFound('Project');
    }
    return reply.status(201).send(ok(version));
  });
}
