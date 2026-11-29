// @sandpay/compat — run the same payment stories through every gateway's API and check
// they agree. Also exports the normalisers, so apps can map every gateway to one model.
export * from './drivers.ts';
export * from './normalize.ts';
export * from './suite.ts';
