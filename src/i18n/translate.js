import es from "./es.js";
import en from "./en.js";

const DICTIONARIES = { es, en };

function getByPath(object, key) {
  if (!object || !key) return undefined;
  return key
    .split(".")
    .reduce(
      (acc, part) => (acc && acc[part] !== undefined ? acc[part] : undefined),
      object,
    );
}

export function translate(lang, key, vars = null) {
  const dict = DICTIONARIES[lang] ?? DICTIONARIES.es;
  let template = getByPath(dict, key);
  if (template === undefined) {
    template = getByPath(DICTIONARIES.es, key);
  }
  if (typeof template !== "string") {
    return key;
  }
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, name) =>
    vars[name] !== undefined && vars[name] !== null
      ? String(vars[name])
      : `{${name}}`,
  );
}
