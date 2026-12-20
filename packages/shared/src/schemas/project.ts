import { z } from 'zod';
import { isStorableText, UNSTORABLE_TEXT_MESSAGE } from './text';

const projectName = z
  .string()
  .trim()
  .min(1, 'Project name must not be empty')
  .max(120, 'Project name must be at most 120 characters')
  .refine(isStorableText, `Project name ${UNSTORABLE_TEXT_MESSAGE}`);

const projectDescription = z
  .string()
  .trim()
  .max(2000, 'Description must be at most 2000 characters')
  .refine(isStorableText, `Description ${UNSTORABLE_TEXT_MESSAGE}`);

/** Body of `POST /api/projects`. */
export const createProjectSchema = z.object({
  name: projectName,
  description: projectDescription.default(''),
});

export type CreateProjectRequest = z.input<typeof createProjectSchema>;

/** Body of `PATCH /api/projects/:id`: rename and/or change the description. */
export const updateProjectSchema = z
  .object({
    name: projectName.optional(),
    description: projectDescription.optional(),
  })
  .refine((body) => body.name !== undefined || body.description !== undefined, {
    message: 'Give a name, a description or both',
  });

export type UpdateProjectRequest = z.input<typeof updateProjectSchema>;

/** Query of `GET /api/projects`: one page of projects, newest first. */
export const projectListQuerySchema = z.object({
  limit: z.coerce
    .number()
    .int('limit must be a whole number')
    .min(1, 'limit must be at least 1')
    .max(200, 'limit must be at most 200')
    .default(50),
  offset: z.coerce
    .number()
    .int('offset must be a whole number')
    .min(0, 'offset must not be negative')
    .default(0),
});

export type ProjectListQuery = z.input<typeof projectListQuerySchema>;

/** Path parameter `:id` - projects and graph versions are identified by UUIDs. */
export const idParamSchema = z.object({
  id: z.uuid('Id must be a valid UUID'),
});
