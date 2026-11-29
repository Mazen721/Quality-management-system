import type { NextFunction, Request, Response } from 'express';
import type {
  CreateEventInput,
  EventListQuery,
  UpdateEventClosureInput,
  UpdateEventInput,
  UpdateEventVisibilityInput,
} from '@qms/shared';
import { getAuthenticatedActor } from '../../middlewares/rbac.middleware.js';
import { sendSuccess } from '../../utils/api-response.js';
import { EventsService } from './events.service.js';

export async function listEventsController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = getAuthenticatedActor(req);
    const query = (req.validatedQuery ?? req.query) as EventListQuery;
    const { items, meta } = await EventsService.listEvents(actor, query);
    sendSuccess(res, items, 200, meta);
  } catch (err) {
    next(err);
  }
}

export async function getEventByIdController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = getAuthenticatedActor(req);
    const event = await EventsService.getEventById(actor, String(req.params.id));
    sendSuccess(res, event);
  } catch (err) {
    next(err);
  }
}

export async function createEventController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = getAuthenticatedActor(req);
    const body = req.body as CreateEventInput;
    const event = await EventsService.createEvent(actor, body, req);
    sendSuccess(res, event, 201);
  } catch (err) {
    next(err);
  }
}

export async function updateEventController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = getAuthenticatedActor(req);
    const body = req.body as UpdateEventInput;
    const event = await EventsService.updateEvent(
      actor,
      String(req.params.id),
      body,
      req,
    );
    sendSuccess(res, event);
  } catch (err) {
    next(err);
  }
}

export async function updateEventVisibilityController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = getAuthenticatedActor(req);
    const body = req.body as UpdateEventVisibilityInput;
    const event = await EventsService.updateEventVisibility(
      actor,
      String(req.params.id),
      body,
      req,
    );
    sendSuccess(res, event);
  } catch (err) {
    next(err);
  }
}

export async function syncEventTargetsController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = getAuthenticatedActor(req);
    const result = await EventsService.syncTargets(
      actor,
      String(req.params.id),
      req,
    );
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function updateEventClosureController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = getAuthenticatedActor(req);
    const body = req.body as UpdateEventClosureInput;
    const event = await EventsService.updateEventClosure(
      actor,
      String(req.params.id),
      body,
      req,
    );
    sendSuccess(res, event);
  } catch (err) {
    next(err);
  }
}
