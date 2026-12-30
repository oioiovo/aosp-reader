// Bounded, straight-line Java facts. Unsupported statements end the prefix:
// a stale constant is worse than an unknown guard.
import { compile } from "./cfg.js";
const children = (n) =>
  n?.children().filter((x) => x.isNamed() && !x.kind().endsWith("comment")) ||
  [];
const name = (n) => n.field("name")?.text();
const pos = (n) => n.range().start.index;
const inside = (n, at) => n && pos(n) <= at && at < n.range().end.index;
const op = (n) => n.field("operator")?.text();
const integer = Number.isInteger;
function literal(s) {
  if (s === "true" || s === "false") return s === "true";
  if (/^-?(0|[1-9]\d*)$/.test(s) && Number(s) === (Number(s) | 0))
    return Number(s);
}
function binary(a, b, o) {
  if (
    a === undefined ||
    b === undefined ||
    a instanceof Map ||
    b instanceof Map
  )
    return;
  if (o === "==" || o === "!=") return (a === b) === (o === "==");
  if (typeof a === "boolean" && typeof b === "boolean") {
    if (o === "||") return a || b;
    if (o === "&&") return a && b;
  }
  if (!integer(a) || !integer(b)) return;
  switch (o) {
    case ">":
      return a > b;
    case ">=":
      return a >= b;
    case "<":
      return a < b;
    case "<=":
      return a <= b;
    case "+":
      return (a + b) | 0;
    case "-":
      return (a - b) | 0;
    case "*":
      return Math.imul(a, b);
    case "&":
      return a & b;
    case "|":
      return a | b;
    case "^":
      return a ^ b;
  }
}
function single(methods, owner, method, arity) {
  const matches = methods.get(owner + "." + method + "/" + arity) || [];
  if (matches.length === 1 && !matches[0].abstract) return matches[0];
}
// A lambda that never escapes an unused local or an ignored formal cannot run.
// Unknown implementations and escaped callbacks stay eligible.
function unused(lambda, g, d, methods) {
  const parent = lambda.parent();
  if (
    parent.kind() === "variable_declarator" &&
    parent.parent().kind() === "local_variable_declaration"
  ) {
    const local = name(parent);
    return !g.body
      .findAll({ rule: { kind: "identifier" } })
      .some((n) => pos(n) > pos(lambda) && n.text() === local);
  }
  if (parent.kind() !== "argument_list") return false;
  const invocation = parent.parent();
  if (invocation.kind() !== "method_invocation") return false;
  const args = children(parent),
    i = args.findIndex((x) => pos(x) === pos(lambda));
  const receiver = invocation.field("object");
  let owner = d.owner;
  if (receiver && receiver.kind() !== "this") {
    if (receiver.kind() === "object_creation_expression")
      owner = receiver.field("type")?.text();
    else {
      const call = g.calls.find(
        (x) => x.pos === pos(invocation) && x.name === name(invocation),
      );
      const w = call && g.reaching(receiver.text(), call.pos, call.block);
      owner = w?.allocation;
    }
  }
  if (!owner || i < 0) return false;
  const method = single(methods, owner, name(invocation), args.length);
  const body = method && compile(method)?.body;
  return (
    !!body &&
    !!method.formals[i] &&
    !body
      .findAll({ rule: { kind: "identifier" } })
      .some((n) => n.text() === method.formals[i])
  );
}
export function inspect(g, call, d, target, methods, bindings) {
  const fields = new Map(),
    locals = new Map();
  const result = { fields };
  if (!g.body) return result;
  const ancestors = call.ast.ancestors();
  const lambda = ancestors.find((n) => n.kind() === "lambda_expression");
  if (lambda)
    return ancestors.some(
      (n) => n.kind() === "lambda_expression" && unused(n, g, d, methods),
    )
      ? null
      : result;
  const chain = ancestors.filter(
    (n) => n.kind() !== "block" && n.kind() !== "method_declaration",
  );
  const top = chain.find(
    (n) => n.parent()?.kind() === "block" && pos(n.parent()) === pos(g.body),
  );
  if (!top) return result;
  const direct = !call.receiver || call.receiver === "this";
  const propagate =
    direct &&
    target.owner === d.owner &&
    target.name === call.name &&
    top.kind() === "expression_statement" &&
    children(top)[0]?.kind() === "method_invocation" &&
    pos(children(top)[0]) === call.pos;
  if (
    !propagate &&
    !chain.some((n) =>
      [
        "if_statement",
        "for_statement",
        "while_statement",
        "binary_expression",
        "ternary_expression",
      ].includes(n.kind()),
    )
  )
    return result;
  for (const p of g.params) locals.set(p, literal(bindings.get(p)?.literal));
  for (const [k, v] of bindings)
    if (k?.startsWith("this.")) fields.set(k.slice(5), literal(v.literal));
  function read(n, depth = 0) {
    if (!n || depth > 18) return;
    const sub = (x) => read(x, depth + 1);
    switch (n.kind()) {
      case "parenthesized_expression":
        return sub(children(n)[0]);
      case "identifier":
        return locals.has(n.text())
          ? locals.get(n.text())
          : fields.get(n.text());
      case "field_access": {
        const obj = n.field("object");
        return (obj.text() === "this" ? fields : sub(obj))?.get?.(
          n.field("field").text(),
        );
      }
      case "array_access":
        return sub(n.field("array"))?.get?.(sub(n.field("index")));
      case "array_initializer":
        return new Map(children(n).map((x, i) => [i, sub(x)]));
      case "binary_expression":
        return binary(sub(n.field("left")), sub(n.field("right")), op(n));
      case "unary_expression": {
        const x = sub(n.field("operand"));
        if (op(n) === "!" && typeof x === "boolean") return !x;
        break;
      }
      case "method_invocation": {
        if (n.field("object") || children(n.field("arguments")).length) return;
        const h = single(methods, d.owner, name(n), 0);
        const body = h && children(compile(h)?.body);
        if (body?.length === 1 && body[0].kind() === "return_statement")
          return literal(children(body[0])[0]?.text());
        return;
      }
      default:
        return literal(n.text());
    }
  }
  function step(n) {
    if (n.kind() === "local_variable_declaration") {
      const type = n.field("type")?.text();
      for (const v of children(n).filter(
        (x) => x.kind() === "variable_declarator",
      )) {
        const init = v.field("value");
        if (
          init?.find({
            rule: {
              any: [
                "assignment_expression",
                "update_expression",
                "method_invocation",
              ].map((kind) => ({ kind })),
            },
          })
        )
          return false;
        const val =
          init?.kind() === "object_creation_expression"
            ? new Map()
            : read(init);
        locals.set(
          name(v),
          val instanceof Map || ["boolean", "int", "var"].includes(type)
            ? val
            : undefined,
        );
      }
      return true;
    }
    if (n.kind() !== "expression_statement") return false;
    const expr = children(n)[0];
    if (expr.kind() === "assignment_expression" && op(expr) === "=") {
      const lhs = expr.field("left"),
        rhs = expr.field("right");
      if (
        !["true", "false", "decimal_integer_literal", "identifier"].includes(
          rhs.kind(),
        )
      )
        return false;
      if (lhs.kind() === "identifier" && locals.has(lhs.text()))
        locals.set(lhs.text(), read(rhs));
      else if (
        lhs.kind() === "field_access" &&
        read(lhs.field("object")) instanceof Map
      )
        read(lhs.field("object")).set(lhs.field("field").text(), read(rhs));
      else return false;
      return true;
    }
    if (expr.kind() !== "method_invocation" || expr.field("object"))
      return false;
    const args = children(expr.field("arguments"));
    const h = single(methods, d.owner, name(expr), args.length);
    const body = h && children(compile(h)?.body);
    if (body?.length !== 1 || body[0].kind() !== "expression_statement")
      return false;
    const assign = children(body[0])[0];
    if (assign.kind() !== "assignment_expression" || op(assign) !== "=")
      return false;
    const key = assign.field("left").text(),
      j = h.formals.indexOf(assign.field("right").text());
    if (
      !/^(this\.)?\w+$/.test(key) ||
      h.formals.includes(key) ||
      j < 0 ||
      !["int", "boolean"].includes(h.params[j])
    )
      return false;
    if (
      args.some(
        (a) =>
          !["identifier", "true", "false", "decimal_integer_literal"].includes(
            a.kind(),
          ),
      )
    )
      return false;
    fields.set(key.replace(/^this\./, ""), read(args[j]));
    return true;
  }
  for (const statement of children(g.body)) {
    if (pos(statement) >= pos(top)) break;
    if (!step(statement)) return { fields: new Map() };
  }
  if (propagate && call.args.every((a) => /^[\w$]+$/.test(a)))
    result.carry = true;
  // Only the first test can prove a loop body unreachable. Never use
  // first-iteration facts to reject calls inside a later iteration.
  if (["for_statement", "while_statement"].includes(top.kind())) {
    const init = top.field("init");
    if (init && !step(init)) return result;
    return inside(top.field("body"), call.pos) &&
      read(top.field("condition")) === false
      ? null
      : result;
  }
  // An earlier invocation or increment can change a subsequent test.
  const condition = top.field("condition");
  if (
    condition?.find({
      rule: {
        any: [{ kind: "update_expression" }, { kind: "assignment_expression" }],
      },
    })
  )
    return result;
  if (top.kind() === "if_statement" && condition) {
    if (
      !inside(condition, call.pos) &&
      condition
        .findAll({ rule: { kind: "method_invocation" } })
        .some((x) => read(x) === undefined)
    )
      return result;
    const cond = read(condition);
    if (
      (inside(top.field("consequence"), call.pos) && cond === false) ||
      (inside(top.field("alternative"), call.pos) && cond === true)
    )
      return null;
  }
  if (
    ![
      "expression_statement",
      "return_statement",
      "local_variable_declaration",
      "if_statement",
    ].includes(top.kind())
  )
    return result;
  if (top.kind() === "if_statement" && !inside(condition, call.pos))
    return result;
  if (
    top.find({
      rule: {
        any: [{ kind: "update_expression" }, { kind: "assignment_expression" }],
      },
    })
  )
    return result;
  if (
    top
      .findAll({ rule: { kind: "method_invocation" } })
      .some((x) => pos(x) < call.pos && read(x) === undefined)
  )
    return result;
  for (const n of chain) {
    if (
      n.kind() === "binary_expression" &&
      inside(n.field("right"), call.pos)
    ) {
      const left = read(n.field("left"));
      if (
        (op(n) === "&&" && left === false) ||
        (op(n) === "||" && left === true)
      )
        return null;
    }
    if (n.kind() === "ternary_expression") {
      const test = read(n.field("condition"));
      if (
        (test === false && inside(n.field("consequence"), call.pos)) ||
        (test === true && inside(n.field("alternative"), call.pos))
      )
        return null;
    }
  }
  return result;
}
