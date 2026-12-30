import { Ajv } from 'ajv';
import type { AnySchemaObject, ValidateFunction } from 'ajv';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const SPEC_URL = 'https://raw.githubusercontent.com/Asana/openapi/master/defs/asana_oas.yaml';
const CACHE = fileURLToPath(new URL('../node_modules/.cache/asana-openapi.yaml', import.meta.url));

interface Parameter {
  $ref?: string;
  name: string;
  in: string;
  required?: boolean;
  schema?: { items?: { enum?: string[] } };
}

interface Schema {
  $ref?: string;
  allOf?: Schema[];
  oneOf?: Schema[];
  anyOf?: Schema[];
  properties?: Record<string, Schema>;
  additionalProperties?: boolean | Schema;
}

interface Content {
  content?: Record<string, { schema?: Schema }>;
}

interface Operation {
  parameters?: Parameter[];
  requestBody?: Content;
  responses: Record<string, Content>;
}

interface Specification {
  paths: Record<string, Record<string, Operation> & { parameters?: Parameter[] }>;
  components: { parameters: Record<string, Parameter>; schemas: Record<string, Schema> };
}

function isBaseField(field: string): boolean {
  return /(^|\.)(gid|resource_type)$/.test(field);
}

export interface CheckedExchange {
  method: string;
  path: string;
  query: Record<string, string | undefined>;
  body: unknown;
  status: number;
  answer: unknown;
}

export class AsanaSpec {
  readonly #spec: Specification;
  readonly #ajv: Ajv;
  readonly #validators = new Map<string, ValidateFunction>();

  constructor(spec: Specification) {
    this.#spec = spec;
    this.#ajv = new Ajv({ strict: false, allErrors: true, validateFormats: false });
    this.#ajv.addSchema({ $id: 'asana', components: toJsonSchema(spec.components) });
  }

  static async load(): Promise<AsanaSpec> {
    if (!existsSync(CACHE)) {
      const answer = await fetch(SPEC_URL);
      if (!answer.ok) {
        throw new Error(`the OpenAPI spec of Asana answered with HTTP ${answer.status}`);
      }
      mkdirSync(dirname(CACHE), { recursive: true });
      writeFileSync(CACHE, await answer.text());
    }
    return new AsanaSpec(parse(readFileSync(CACHE, 'utf8')));
  }

  problemsOf(exchange: CheckedExchange): string[] {
    const path = exchange.path.replace(/^\/api\/1\.0/, '');
    const place = `${exchange.method} ${path.replace(/\d+/g, '{gid}')}`;
    const template = this.#templateOf(path, exchange.method);
    const operation = template && this.#spec.paths[template]?.[exchange.method.toLowerCase()];
    if (!template || !operation) {
      return [`${place}: Asana has no such endpoint`];
    }
    const problems = [...this.#queryProblems(template, operation, exchange), ...this.#bodyProblems(template, operation, exchange)];
    if (exchange.status < 300) {
      problems.push(...this.#answerProblems(template, operation, exchange));
    }
    return problems.map((problem) => `${place}: ${problem}`);
  }

  #templateOf(path: string, method: string): string | undefined {
    const parts = path.split('/');
    const matches = Object.keys(this.#spec.paths).filter((template) => {
      const templateParts = template.split('/');
      return (
        templateParts.length === parts.length &&
        templateParts.every((part, index) => part.startsWith('{') || part === parts[index]) &&
        this.#spec.paths[template]?.[method.toLowerCase()] !== undefined
      );
    });
    return matches.toSorted((left, right) => left.split('{').length - right.split('{').length)[0];
  }

  #queryProblems(template: string, operation: Operation, { query }: CheckedExchange): string[] {
    const parameters = [...(this.#spec.paths[template]?.parameters ?? []), ...(operation.parameters ?? [])]
      .map((parameter) => (parameter.$ref ? (this.#spec.components.parameters[nameOf(parameter.$ref)] ?? parameter) : parameter))
      .filter((parameter) => parameter.in === 'query');
    const known = new Map(parameters.map((parameter) => [parameter.name, parameter]));
    const unknown = Object.keys(query).filter((name) => !known.has(name));
    const missing = parameters.filter(({ name, required }) => required === true && query[name] === undefined).map(({ name }) => name);
    const allowedFields = known.get('opt_fields')?.schema?.items?.enum;
    const fields = query.opt_fields?.split(',') ?? [];
    const unknownFields = allowedFields ? fields.filter((field) => !isBaseField(field) && !allowedFields.includes(field)) : [];
    return [
      ...unknown.map((name) => `unknown query parameter ${name}`),
      ...missing.map((name) => `missing query parameter ${name}`),
      ...unknownFields.map((field) => `unknown opt_fields value ${field}`),
    ];
  }

  #bodyProblems(template: string, operation: Operation, { method, body }: CheckedExchange): string[] {
    const schema = operation.requestBody?.content?.['application/json']?.schema;
    if (body === null) {
      return [];
    }
    if (!schema) {
      return ['the endpoint takes no JSON body'];
    }
    return [...this.#unknownProperties(schema, body, 'body'), ...this.#validate(`${method} ${template} request`, schema, body)];
  }

  #answerProblems(template: string, operation: Operation, { method, status, query, answer }: CheckedExchange): string[] {
    const schema = operation.responses[String(status)]?.content?.['application/json']?.schema;
    if (!schema) {
      return [`the endpoint does not answer with HTTP ${status}`];
    }
    const unknown = query.opt_fields === undefined ? this.#unknownProperties(schema, answer, 'answer') : [];
    return [...unknown, ...this.#validate(`${method} ${template} ${status}`, schema, answer)];
  }

  #validate(key: string, schema: Schema, value: unknown): string[] {
    const validator = this.#validators.get(key) ?? this.#ajv.compile(withAbsoluteReferences(schema));
    this.#validators.set(key, validator);
    return validator(value)
      ? []
      : (validator.errors ?? [])
          .filter(({ keyword }) => keyword !== 'required')
          .map(({ instancePath, message }) => `${instancePath.replace(/\/\d+/g, '/*')} ${message ?? 'is not valid'}`);
  }

  #unknownProperties(schema: Schema, value: unknown, place: string): string[] {
    if (Array.isArray(value)) {
      return value.flatMap((item) => this.#unknownProperties(this.#itemsOf(schema), item, `${place}[]`));
    }
    if (typeof value !== 'object' || value === null) {
      return [];
    }
    const { properties, isOpen } = this.#propertiesOf(schema);
    if (isOpen || Object.keys(properties).length === 0) {
      return [];
    }
    return Object.entries(value).flatMap(([name, child]) => {
      const property = properties[name];
      return property ? this.#unknownProperties(property, child, `${place}.${name}`) : [`unknown property ${place}.${name}`];
    });
  }

  #itemsOf(schema: Schema): Schema {
    const resolved = this.#resolve(schema);
    return 'items' in resolved && typeof resolved.items === 'object' && resolved.items !== null ? resolved.items : {};
  }

  #propertiesOf(schema: Schema): { properties: Record<string, Schema>; isOpen: boolean } {
    const resolved = this.#resolve(schema);
    const parts = [...(resolved.allOf ?? []), ...(resolved.oneOf ?? []), ...(resolved.anyOf ?? [])].map((part) => this.#propertiesOf(part));
    const isOpen = typeof resolved.additionalProperties === 'object' || resolved.additionalProperties === true;
    return {
      properties: Object.assign({}, ...parts.map(({ properties }) => properties), resolved.properties ?? {}),
      isOpen: isOpen || parts.some((part) => part.isOpen),
    };
  }

  #resolve(schema: Schema): Schema {
    return schema.$ref ? this.#resolve(this.#spec.components.schemas[nameOf(schema.$ref)] ?? {}) : schema;
  }
}

function nameOf(reference: string): string {
  return reference.split('/').at(-1) ?? '';
}

function withAbsoluteReferences(schema: Schema): AnySchemaObject {
  return JSON.parse(JSON.stringify(toJsonSchema(schema)).replaceAll('"#/components', '"asana#/components'));
}

function toJsonSchema(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(toJsonSchema);
  }
  if (!isRecord(value)) {
    return value;
  }
  const parts = Array.isArray(value.allOf) ? value.allOf : [];
  const isNullable = value.nullable === true || parts.some((part) => isRecord(part) && part.nullable === true);
  const converted = Object.fromEntries(
    Object.entries(value)
      .filter(([key, child]) => key !== 'nullable' || typeof child !== 'boolean')
      .map(([key, child]) => [
        key,
        key === 'allOf' && isNullable ? parts.map((part) => toJsonSchema(withoutNullable(part))) : toJsonSchema(child),
      ]),
  );
  return isNullable ? { anyOf: [{ type: 'null' }, converted] } : converted;
}

function withoutNullable(value: unknown): unknown {
  return isRecord(value) ? Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'nullable')) : value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
