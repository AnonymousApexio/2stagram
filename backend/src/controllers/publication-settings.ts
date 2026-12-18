import type { Request, Response } from 'express';
import type { createPublicationService } from '../services/publications.ts';
import type { Actor } from '../services/publication-types.ts';

type Service = ReturnType<typeof createPublicationService>;

/**
 * Connects account publication-setting HTTP requests to the shared service.
 * @param service - Publication service with trusted persistence adapters.
 * @param identity - Resolver for the authenticated request actor.
 * @returns Express handlers for reading and updating the account setting.
 */
export function createPublicationSettingController(
  service: Service,
  identity: (request: Request) => Actor,
) {
  function get(request: Request, response: Response) {
    response.json(service.getPublicationSetting(identity(request)));
  }
  function update(request: Request, response: Response) {
    response.json(
      service.updatePublicationSetting({
        actor: identity(request),
        input: request.body,
      }),
    );
  }
  return { get, update };
}
