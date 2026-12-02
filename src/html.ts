import { type HTMLElement as ParsedElement, parse } from "node-html-parser";

const WHITESPACE = /[\s\u00a0]+/g;

/** 页面文本统一压缩空白，卡片标题、简介和验证提示都使用这份结果。 */
export function normalizeText(value: string): string {
  return value.replace(WHITESPACE, " ").trim();
}

/** 对 node-html-parser 的轻量包装，保持插件内部使用的小型 DOM 接口。 */
export class HtmlElement {
  readonly node: ParsedElement;

  constructor(node: ParsedElement) {
    this.node = node;
  }

  get tag(): string {
    return (this.node.tagName ?? "").toLowerCase();
  }

  /** 全部后代文本，HTML 实体已解码，空白已压缩。 */
  get text(): string {
    return normalizeText(this.node.text ?? "");
  }

  get children(): HtmlElement[] {
    return this.node.children.map((child) => new HtmlElement(child));
  }

  get parent(): HtmlElement | null {
    const parent = this.node.parentNode;
    return parent && parent.nodeType === 1
      ? new HtmlElement(parent as ParsedElement)
      : null;
  }

  get nextElementSibling(): HtmlElement | null {
    const sibling = this.node.nextElementSibling;
    return sibling ? new HtmlElement(sibling) : null;
  }

  get previousElementSibling(): HtmlElement | null {
    const sibling = this.node.previousElementSibling;
    return sibling ? new HtmlElement(sibling) : null;
  }

  attr(name: string): string | undefined {
    return this.node.getAttribute(name);
  }

  hasClass(name: string): boolean {
    return this.node.classList.contains(name);
  }

  select(selector: string): HtmlElement[] {
    return this.node
      .querySelectorAll(selector)
      .map((element) => new HtmlElement(element));
  }

  selectFirst(selector: string): HtmlElement | null {
    const element = this.node.querySelector(selector);
    return element ? new HtmlElement(element) : null;
  }
}

export class HtmlDocument {
  /** 原始 HTML，播放页从这里提取 player_aaaa 等脚本变量。 */
  readonly source: string;
  readonly root: HtmlElement;

  constructor(source: string) {
    this.source = source;
    // 站点模板偶尔缺少闭合标签，交给解析器自动补齐。
    this.root = new HtmlElement(
      parse(source, {
        comment: false,
        parseNoneClosedTags: true,
      }),
    );
  }

  get body(): HtmlElement {
    return this.selectFirst("body") ?? this.root;
  }

  title(): string {
    return this.selectFirst("title")?.text ?? "";
  }

  select(selector: string): HtmlElement[] {
    return this.root.select(selector);
  }

  selectFirst(selector: string): HtmlElement | null {
    return this.root.selectFirst(selector);
  }
}

export function parseHtml(html: string): HtmlDocument {
  return new HtmlDocument(html);
}
