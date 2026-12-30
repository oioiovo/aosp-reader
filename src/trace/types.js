const type = (n) =>
  n?.text().split("<")[0].replace(/\[\]/g, "").split(".").at(-1);
const key = (n) => n.range().start.index;
const owner = (n) =>
  n
    .ancestors()
    .find((p) =>
      [
        "class_declaration",
        "interface_declaration",
        "record_declaration",
        "enum_declaration",
      ].includes(p.kind()),
    );
const name = (n) => n?.field("name")?.text();
export function environment(root) {
  const interfaces = new Map(),
    bindings = new Map(),
    classes = new Set(),
    fields = new Map(),
    locals = new Map(),
    parents = new Map();
  for (const n of root.findAll({
    rule: {
      any: [
        "class_declaration",
        "interface_declaration",
        "variable_declarator",
        "formal_parameter",
        "assignment_expression",
      ].map((kind) => ({ kind })),
    },
  })) {
    if (n.kind() === "assignment_expression") {
      const v = n.field("right"),
        f = n
          .field("left")
          ?.text()
          .replace(/^this\./, "");
      if (v?.kind() === "object_creation_expression" && f)
        bindings.set(name(owner(n)) + "." + f, type(v.field("type")));
      continue;
    }
    if (["class_declaration", "interface_declaration"].includes(n.kind())) {
      classes.add(name(n));
      const list = n
        .children()
        .find((x) =>
          ["super_interfaces", "extends_interfaces"].includes(x.kind()),
        );
      if (list)
        interfaces.set(
          name(n),
          list
            .text()
            .replace(/^(implements|extends)\s+/, "")
            .replace(/<[^>]*>/g, "")
            .split(",")
            .map((s) => s.trim().split(".").at(-1)),
        );
      const base = n
        .field("superclass")
        ?.text()
        .replace(/^extends\s+/, "");
      if (base) parents.set(name(n), base);
      continue;
    }
    const p = n.kind() === "formal_parameter" ? n : n.parent(),
      t = type(p.field("type"));
    if (!t) continue;
    if (p.kind() === "field_declaration") {
      const k = name(owner(n)) + "." + name(n);
      fields.set(k, t);
      const v = n.field("value");
      if (v?.kind() === "object_creation_expression")
        bindings.set(k, type(v.field("type")));
      if (v?.text().endsWith(".this"))
        bindings.set(k, v.text().split(".").at(-2));
    } else {
      const ancestors = n.ancestors();
      const m = ancestors.find((x) => x.kind() === "method_declaration");
      if (!m) continue;
      const scope = ancestors
        .find((x) =>
          ["block", "method_declaration", "lambda_expression"].includes(
            x.kind(),
          ),
        )
        .range();
      const id = key(m) + ":" + name(n);
      if (!locals.has(id)) locals.set(id, []);
      locals.get(id).push({ t, start: key(n), end: scope.end.index });
    }
  }
  function infer(obj, m, d) {
    if (!obj) return d.owner;
    if (obj.kind() === "decimal_integer_literal")
      return /[lL]$/.test(obj.text()) ? "long" : "int";
    if (obj.kind() === "string_literal") return "String";
    if (["true", "false"].includes(obj.kind())) return "boolean";
    const raw = obj.text();
    if (raw === "this") return d.owner;
    if (raw === "super") return parents.get(d.owner);
    if (raw.endsWith(".this")) return raw.split(".").at(-2);
    if (obj.kind() === "method_invocation")
      return {
        on: infer(obj.field("object"), m, d),
        method: name(obj),
        arity: obj
          .field("arguments")
          .children()
          .filter((n) => n.isNamed()).length,
      };
    if (obj.kind() === "field_access")
      return {
        on: infer(obj.field("object"), m, d),
        field: obj.field("field")?.text(),
      };
    if (["object_creation_expression", "cast_expression"].includes(obj.kind()))
      return type(obj.field("type"));
    if (obj.kind() === "parenthesized_expression")
      return infer(
        obj.children().find((n) => n.isNamed()),
        m,
        d,
      );
    if (obj.kind() !== "identifier") return;
    const local = locals
      .get(key(m) + ":" + raw)
      ?.findLast((x) => x.start < key(obj) && x.end >= key(obj));
    return (
      local?.t ||
      fields.get(d.owner + "." + raw) ||
      fields.get(name(owner(owner(m))) + "." + raw) ||
      (/^[A-Z]/.test(raw) ? raw : { on: d.owner, field: raw })
    );
  }
  return { fields, parents, interfaces, bindings, classes, infer };
}
export function resolver(defs, envs) {
  const interfaces = new Map(),
    bindings = new Map(),
    fields = new Map(),
    parents = new Map(),
    methods = new Map();
  for (const env of envs) {
    for (const [k, v] of env.interfaces || []) interfaces.set(k, v);
    for (const [k, v] of env.bindings || []) bindings.set(k, v);
    for (const [k, v] of env.fields) fields.set(k, v);
    for (const [k, v] of env.parents) parents.set(k, v);
  }
  for (const d of defs) {
    const k = d.key + "/" + d.arity;
    if (!methods.has(k)) methods.set(k, []);
    methods.get(k).push(d);
  }
  function lineage(t) {
    const a = [];
    while (t && !a.includes(t)) {
      a.push(t);
      t = parents.get(t);
    }
    return a;
  }
  function resolve(x) {
    if (!x || typeof x === "string") return x;
    for (const t of lineage(resolve(x.on))) {
      const result = x.field
        ? fields.get(t + "." + x.field)
        : methods.get(t + "." + x.method + "/" + x.arity)?.[0]?.returns;
      if (result) return result;
    }
  }
  function supers(t, seen = new Set()) {
    if (!t || seen.has(t)) return seen;
    seen.add(t);
    for (const x of [parents.get(t), ...(interfaces.get(t) || [])])
      supers(x, seen);
    return seen;
  }
  return { resolve, lineage, methods, supers, bindings, parents, interfaces };
}
