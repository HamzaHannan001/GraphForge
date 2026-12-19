import { z } from 'zod';
import { isStorableText, UNSTORABLE_TEXT_MESSAGE } from './text';

/** Body of `POST /api/projects`. */
export const createProjectSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Project name must not be empty')
    .max(120, 'Project name must be at most 120 characters')
    .refine(isStorableText, `Project name ${UNSTORABLE_TEXT_MESSAGE}`),
  description: z
    .string()
    .trim()
    .max(2000, 'Description must be at most 2000 characters')
    .refine(isStorableText, `Description ${UNSTORABLE_TEXT_MESSAGE}`)
    .default(''),
});

export type CreateProjectRequest = z.input<typeof createProjectSchema>;

/** Path parameter `:id` - projects and graph versions are identified by UUIDs. */
export const idParamSchema = z.object({
  id: z.uuid('Id must be a valid UUID'),
});
