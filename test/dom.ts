import type { DomField, DomOptions, DomQueries, DomRow } from "@plugscape/sdk";
import {
  createMockHost,
  type MockHost,
  type MockHostOptions,
} from "@plugscape/testing";
import { type HTMLElement, parse } from "node-html-parser";

const WHITESPACE = /[\s\u00a0]+/g;

function normalize(value: string): string {
  return value.replace(WHITESPACE, " ").trim();
}

function readAttribute(
  node: HTMLElement,
  name: string,
  absolute: boolean,
  baseUrl: string,
): string | null {
  const value = node.getAttribute(name);
  if (!value) return null;
  if (!absolute) return value;
  try {
    return new URL(value, baseUrl).href;
  } catch {
    return value;
  }
}

function readField(
  node: HTMLElement,
  field: DomField,
  baseUrl: string,
): string | null {
  const selected = field.select ? node.querySelector(field.select) : node;
  if (!selected) return null;

  switch (field.read) {
    case "text":
      return normalize(selected.text);
    case "ownText":
      return normalize(
        selected.childNodes
          .filter((child) => child.nodeType === 3)
          .map((child) => child.text)
          .join(""),
      );
    case "innerHtml":
      return selected.innerHTML;
    case "outerHtml":
      return selected.outerHTML;
    case "data":
      return (selected as HTMLElement & { rawText?: string }).rawText ?? "";
    case "attr":
    case "absUrl": {
      const attrs = Array.isArray(field.attr) ? field.attr : [field.attr];
      for (const attr of attrs) {
        const value = readAttribute(
          selected,
          attr,
          field.read === "absUrl",
          baseUrl,
        );
        if (value) return value;
      }
      return null;
    }
    default:
      return null;
  }
}

/** 在测试里用 node-html-parser 模拟宿主原生 DOM 的查询结果。 */
function evaluate(
  node: HTMLElement,
  queries: DomQueries,
  baseUrl: string,
): Record<string, DomRow[]> {
  const result: Record<string, DomRow[]> = {};
  for (const [key, query] of Object.entries(queries)) {
    let elements = query.select ? node.querySelectorAll(query.select) : [node];
    if (query.limit !== undefined) {
      elements = elements.slice(0, query.limit);
    }

    result[key] = elements.map((element) => {
      const row: DomRow = {};
      for (const [name, field] of Object.entries(query.fields ?? {})) {
        row[name] = readField(element, field, baseUrl);
      }
      for (const [name, list] of Object.entries(query.lists ?? {})) {
        row[name] = evaluate(element, { [name]: list }, baseUrl)[name] ?? [];
      }
      return row;
    });
  }
  return result;
}

function extractDom(args: readonly unknown[]): unknown {
  const source = args[0];
  const queries = (args[1] ?? {}) as DomQueries;
  const options = (args[2] ?? {}) as DomOptions;
  const html =
    typeof source === "string"
      ? source
      : new TextDecoder("utf-8").decode(source as Uint8Array);
  const root = parse(html, {
    comment: false,
    parseNoneClosedTags: true,
  });
  return evaluate(root, queries, options.baseUrl ?? "");
}

/** 在测试宿主中注册原生 DOM 提取实现。 */
export function createTestHost(options: MockHostOptions = {}): MockHost {
  return createMockHost({
    ...options,
    native: {
      "dom.extract": extractDom,
      ...options.native,
    },
  });
}
