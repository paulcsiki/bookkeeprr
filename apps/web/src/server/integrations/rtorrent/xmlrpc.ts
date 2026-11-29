import { XMLParser } from 'fast-xml-parser';

export type XmlRpcValue =
  string | number | boolean | Buffer | XmlRpcValue[] | { [k: string]: XmlRpcValue };

export class XmlRpcFault extends Error {
  code: number;
  faultString: string;
  constructor(code: number, faultString: string) {
    super(`xmlrpc fault ${code}: ${faultString}`);
    this.name = 'XmlRpcFault';
    this.code = code;
    this.faultString = faultString;
  }
}

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function encodeValue(v: XmlRpcValue): string {
  let inner: string;
  if (typeof v === 'string') {
    inner = `<string>${escapeXml(v)}</string>`;
  } else if (typeof v === 'number') {
    if (Number.isInteger(v)) {
      inner = v >= -2147483648 && v <= 2147483647 ? `<i4>${v}</i4>` : `<i8>${v}</i8>`;
    } else {
      inner = `<double>${v}</double>`;
    }
  } else if (typeof v === 'boolean') {
    inner = `<boolean>${v ? 1 : 0}</boolean>`;
  } else if (Buffer.isBuffer(v)) {
    inner = `<base64>${v.toString('base64')}</base64>`;
  } else if (Array.isArray(v)) {
    inner = `<array><data>${v.map(encodeValue).join('')}</data></array>`;
  } else {
    const members = Object.entries(v)
      .map(([k, val]) => `<member><name>${escapeXml(k)}</name>${encodeValue(val)}</member>`)
      .join('');
    inner = `<struct>${members}</struct>`;
  }
  return `<value>${inner}</value>`;
}

export function encodeCall(method: string, params: XmlRpcValue[]): string {
  const ps = params.map((p) => `<param>${encodeValue(p)}</param>`).join('');
  return `<?xml version="1.0"?><methodCall><methodName>${escapeXml(method)}</methodName><params>${ps}</params></methodCall>`;
}

// preserveOrder node: { tagName: XNode[], ':@'?: attrs } or { '#text': string }
type XNode = Record<string, unknown>;

const parser = new XMLParser({
  preserveOrder: true,
  parseTagValue: false,
  trimValues: false,
  ignoreAttributes: true,
});

const malformed = () => new Error('xmlrpc: malformed response');

function isElement(n: XNode): boolean {
  return !('#text' in n);
}

function tagOf(n: XNode): string {
  return Object.keys(n).find((k) => k !== ':@') as string;
}

function childrenOf(n: XNode): XNode[] {
  return (n[tagOf(n)] as XNode[]) ?? [];
}

function elements(nodes: XNode[]): XNode[] {
  return nodes.filter(isElement);
}

function textOf(nodes: XNode[]): string {
  return nodes
    .filter((n) => '#text' in n)
    .map((n) => String(n['#text']))
    .join('');
}

function findChild(nodes: XNode[], tag: string): XNode | undefined {
  return elements(nodes).find((n) => tagOf(n) === tag);
}

function parseValue(valueNode: XNode): XmlRpcValue {
  const kids = childrenOf(valueNode);
  const els = elements(kids);
  if (els.length === 0) return textOf(kids);
  const typed = els[0];
  if (!typed) return textOf(kids);
  const tag = tagOf(typed);
  const inner = childrenOf(typed);
  switch (tag) {
    case 'string':
      return textOf(inner);
    case 'i4':
    case 'i8':
    case 'int':
    case 'double': {
      const raw = textOf(inner).trim();
      const n = Number(raw);
      if (raw === '' || Number.isNaN(n)) throw malformed();
      return n;
    }
    case 'boolean':
      return textOf(inner).trim() === '1';
    case 'base64':
      return Buffer.from(textOf(inner).replace(/\s+/g, ''), 'base64');
    case 'array': {
      const data = findChild(inner, 'data');
      if (!data) throw malformed();
      return elements(childrenOf(data))
        .filter((n) => tagOf(n) === 'value')
        .map(parseValue);
    }
    case 'struct': {
      const out: { [k: string]: XmlRpcValue } = {};
      for (const m of elements(inner).filter((n) => tagOf(n) === 'member')) {
        const mk = childrenOf(m);
        const name = findChild(mk, 'name');
        const val = findChild(mk, 'value');
        if (!name || !val) throw malformed();
        out[textOf(childrenOf(name))] = parseValue(val);
      }
      return out;
    }
    default:
      // Unknown scalar (e.g. dateTime.iso8601, nil): keep verbatim text.
      return textOf(inner);
  }
}

export function decodeResponse(xml: string): XmlRpcValue {
  let doc: XNode[];
  try {
    doc = parser.parse(xml) as XNode[];
  } catch {
    throw malformed();
  }
  const root = findChild(doc, 'methodResponse');
  if (!root) throw malformed();
  const rootKids = childrenOf(root);

  const fault = findChild(rootKids, 'fault');
  if (fault) {
    const v = findChild(childrenOf(fault), 'value');
    if (!v) throw malformed();
    const s = parseValue(v);
    if (typeof s !== 'object' || Array.isArray(s) || Buffer.isBuffer(s)) throw malformed();
    throw new XmlRpcFault(Number(s.faultCode), String(s.faultString ?? ''));
  }

  const params = findChild(rootKids, 'params');
  const param = params ? findChild(childrenOf(params), 'param') : undefined;
  const value = param ? findChild(childrenOf(param), 'value') : undefined;
  if (!value) throw malformed();
  return parseValue(value);
}
