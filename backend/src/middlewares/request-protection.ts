/**
 * @fileoverview Protections des requêtes qui modifient des données.
 *
 * Sur les méthodes autres que GET, HEAD et OPTIONS :
 * - l'en-tête `Origin` doit correspondre exactement à l'origine autorisée ;
 * - l'en-tête `X-CSRF-Protection: 1` doit être présent ;
 * sinon la requête est refusée en 403 CSRF_REJECTED. Un corps présent doit
 * ensuite être en application/json, ou en multipart/form-data pour l'envoi d'un
 * fichier (contrôlé ensuite par multer sur la route), sinon
 * 415 UNSUPPORTED_MEDIA_TYPE.
 */

import type { Request, RequestHandler } from 'express';

/** Options du middleware. */
export interface RequestProtectionOptions {
  /** Origine autorisée, sans barre finale (ex. `https://2stagram.test`). */
  allowedOrigin: string | string[];
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const CSRF_HEADER_VALUE = '1';
const ACCEPTED_BODY_TYPES = ['application/json', 'multipart/form-data'];

/** Indique si la requête porte un corps (longueur non nulle ou transfert par morceaux). */
function hasBody(request: Request): boolean {
  if (request.headers['transfer-encoding'] !== undefined) return true;
  const length = Number(request.headers['content-length']);
  return Number.isFinite(length) && length > 0;
}

/**
 * Crée le middleware de protection des requêtes.
 * @param options Origine autorisée.
 * @returns Un middleware Express à monter avant l'analyse du corps JSON.
 */
export function requestProtection(
  options: RequestProtectionOptions,
): RequestHandler {
  const allowed = new Set([options.allowedOrigin].flat());
  return (request, response, next) => {
    if (SAFE_METHODS.has(request.method)) {
      next();
      return;
    }

    const originAllowed = allowed.has(request.get('Origin') ?? '');
    const headerPresent =
      request.get('X-CSRF-Protection') === CSRF_HEADER_VALUE;
    if (!originAllowed || !headerPresent) {
      response.status(403).json({
        code: 'CSRF_REJECTED',
        message: 'Requête refusée par la protection CSRF.',
        details: null,
      });
      return;
    }

    if (hasBody(request) && !request.is(ACCEPTED_BODY_TYPES)) {
      response.status(415).json({
        code: 'UNSUPPORTED_MEDIA_TYPE',
        message: 'Format de requête non pris en charge.',
        details: null,
      });
      return;
    }

    next();
  };
}
