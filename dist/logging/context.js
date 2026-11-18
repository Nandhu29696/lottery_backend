import { AsyncLocalStorage } from 'node:async_hooks';
const storage = new AsyncLocalStorage();
export function runWithContext(context, fn) {
    return storage.run(context, fn);
}
export function getContext() {
    return storage.getStore();
}
/** Called by the auth middleware once the caller is known. */
export function setActor(actorType, actorId) {
    const context = storage.getStore();
    if (context) {
        context.actorType = actorType;
        context.actorId = actorId;
    }
}
//# sourceMappingURL=context.js.map