// Extract value transfers from declarations and call sites, independently
// of the spelling of the registration and invocation methods.
export function dispatchIndex(defs, types) {
  const registrations = new Map(),
    factoryTypes = new Set(),
    scheduled = new Map();
  for (const d of defs) {
    if (d.scheduledAt !== undefined)
      scheduled.set(d.source.split("#")[0] + "#" + d.scheduledAt, d);
    const list = [];
    for (const c of d.calls) {
      const receiver = types.resolve(c.expr);
      if (
        !c.receiver ||
        c.receiver === receiver ||
        c.exceptional ||
        c.created?.length !== 1 ||
        !c.created[0]
      )
        continue;
      const declared = c.factoryCall && types.resolve(c.argTypes[0]);
      const factory = declared || c.created[0];
      const later = d.calls.filter(
        (x) => x.offset > c.offset && !x.exceptional,
      );
      const submitted = later.some((x) =>
        x.argumentNames?.includes(c.receiver),
      );
      const targets = types.methods.get(receiver + "." + c.name + "/1") || [];
      const fields = targets.flatMap((x) => x.stored || []);
      if (
        !submitted &&
        (!fields.length || !later.some((x) => x.receiver === c.receiver))
      )
        continue;
      list.push({ ...c, factory, submitted, fields, container: receiver });
      factoryTypes.add(factory);
    }
    if (list.length) registrations.set(d, list);
  }
  return { registrations, factoryTypes, scheduled };
}
export function payloadFor(registrations, c, item) {
  const registration = registrations.findLast(
    (f) => f.offset < c.offset && f.fields.length && f.receiver === c.receiver,
  );
  if (registration)
    return {
      type: registration.factory,
      source: registration.source,
      fields: registration.fields,
      container: registration.container,
    };
  const submit = registrations.find(
    (f) =>
      f.offset < c.offset &&
      f.submitted &&
      c.argumentNames?.includes(f.receiver),
  );
  return submit ? { type: submit.factory, source: submit.source } : item;
}
export function matchesPayload(item, d, c, t, types) {
  if (!item || !types.supers(item.type).has(t)) return false;
  if (
    item.fields &&
    (item.container !== d.owner ||
      !item.fields.includes(c.receiver.replace(/^this\./, "")))
  )
    return false;
  return true;
}
// Only propagate a switch value when the actual argument is a constant
// and the selected switch explicitly consumes the corresponding formal.
export function switchCode(target, call) {
  for (const [i, param] of target.formals.entries()) {
    const token = call.tokens?.[i];
    if (
      token &&
      target.cases.some((x) => x.selector === param && x.code === token)
    )
      return token;
  }
}
