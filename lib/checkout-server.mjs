import * as db from './db.mjs';
import * as payments from './payments.mjs';
import { createCheckout } from './checkout.mjs';
export const checkout = createCheckout(db, payments);
