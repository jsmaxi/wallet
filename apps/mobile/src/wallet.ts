// Wires the engine to the outside world. Screens import from here.
import { createSession } from '@jayx/core';
import { createDevFeePayer } from './adapters/devFeePayer';
import { createKitAccount } from './adapters/kitAccount';

export const feePayer = createDevFeePayer();
export const session = createSession(createKitAccount(feePayer));
