import type { FastifyInstance } from 'fastify';
import { commandRegistry } from '../commands/route.js';
import { AnswerFormField, SubmitForm } from './commands.js';
import { registerFormQueries } from './queries.js';

/** 17 v0.4: tasks and forms. */
export function registerForms(app: FastifyInstance): void {
  const commands = commandRegistry(app);
  commands.register(AnswerFormField);
  commands.register(SubmitForm);
  registerFormQueries(app);
}
