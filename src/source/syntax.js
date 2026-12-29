import { registerDynamicLanguage, kind, parse } from "@ast-grep/napi";
import java from "@ast-grep/lang-java";
import kotlin from "@ast-grep/lang-kotlin";
import cpp from "@ast-grep/lang-cpp";
registerDynamicLanguage({ java, kotlin, cpp });
const definitions = [
  "class_declaration",
  "interface_declaration",
  "record_declaration",
  "enum_declaration",
  "method_declaration",
  "constructor_declaration",
  "object_declaration",
  "function_declaration",
  "function_definition",
  "class_specifier",
  "struct_specifier",
];
const calls = ["method_invocation", "call_expression"];
const ids = [
  "identifier",
  "type_identifier",
  "field_identifier",
  "simple_identifier",
];
function label(n) {
  const kind = n.kind();
  if (kind === "function_definition") {
    const d = n.find({ rule: { kind: "function_declarator" } });
    return d?.field("declarator")?.text().split("::").pop();
  }
  if (kind === "call_expression") {
    const callee = n.children().find((x) => x.isNamed());
    return callee?.text().match(/[\w$]+$/)?.[0];
  }
  return (
    n.field("name") ?? n.children().find((c) => ids.includes(c.kind()))
  )?.text();
}
export function analyze(path, text, mode, query, offset = 0, limit = 40) {
  const lang = /\.java$/.test(path)
    ? "java"
    : /\.kts?$/.test(path)
      ? "kotlin"
      : /\.(c|cc|cpp|cxx|hpp|h|hh)$/.test(path)
        ? "cpp"
        : null;
  if (!lang) throw Error("Syntax tools support Java, Kotlin and C/C++");
  const root = parse(lang, text).root();
  const rows = text.split("\n");
  const kinds =
    mode === "symbol" ? definitions : mode === "calls" ? calls : ids;
  const nodes = root.findAll({
    rule: { any: kinds.filter((k) => kind(lang, k)).map((kind) => ({ kind })) },
  });
  const hits = [];
  for (const n of nodes) {
    const name = mode === "references" ? n.text() : label(n);
    if (!name || (query && name !== query)) continue;
    const { start, end } = n.range();
    const parent = n.ancestors().find((p) => definitions.includes(p.kind()));
    hits.push({
      name,
      kind: n.kind(),
      owner: parent && label(parent),
      start: start.line + 1,
      end: end.line + 1,
      preview: rows[start.line].trim().slice(0, 240),
    });
    if (hits.length > offset + limit) break;
  }
  return {
    lang,
    parseErrors: !!root.find({ rule: { kind: "ERROR" } }),
    hits: hits.slice(offset, offset + limit),
    next: hits.length > offset + limit ? offset + limit : null,
  };
}
