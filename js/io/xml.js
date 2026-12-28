// Small XML parser (enough for Office files; works in the browser and in Node tests).
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export const decode = (s) =>
  s.indexOf('&') < 0 ? s : s.replace(/&(#x?[0-9a-fA-F]+|\w+);/g, (m, e) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : (ENT[e] ?? m));

export const escape = (s) =>
  String(s)
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]/gu, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

class Node {
  constructor(name, attrs) { this.name = name; this.attrs = attrs; this.children = []; this.text = ''; }
  child(name) { return this.children.find((c) => c.name === name); }
  all(name) { return this.children.filter((c) => c.name === name); }
  /** first descendant with this name */
  find(name) {
    for (const c of this.children) {
      if (c.name === name) return c;
      const hit = c.find(name);
      if (hit) return hit;
    }
  }
  findAll(name, out = []) {
    for (const c of this.children) { if (c.name === name) out.push(c); c.findAll(name, out); }
    return out;
  }
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(''); }
}

const TAG = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<[?!][^>]*>|<\/[^>]*>|<([^\s/>]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
const ATTR = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** Element names lose their namespace prefix; attribute names are kept as written. */
export function parseXML(src) {
  const root = new Node('#root', {});
  const stack = [root];
  let last = 0, m;
  TAG.lastIndex = 0;
  while ((m = TAG.exec(src))) {
    const top = stack[stack.length - 1];
    if (m.index > last) top.text += decode(src.slice(last, m.index));
    last = TAG.lastIndex;
    if (m[1] !== undefined) top.text += m[1];
    else if (m[2] !== undefined) {
      const attrs = {};
      let a;
      ATTR.lastIndex = 0;
      while ((a = ATTR.exec(m[3]))) attrs[a[1]] = decode(a[2] ?? a[3]);
      const colon = m[2].indexOf(':');
      const node = new Node(colon < 0 ? m[2] : m[2].slice(colon + 1), attrs);
      top.children.push(node);
      if (!m[4]) stack.push(node);
    } else if (m[0][1] === '/' && stack.length > 1) stack.pop();
  }
  // whitespace between elements is formatting, not content
  const trim = (n) => { if (n.children.length) { n.text = ''; n.children.forEach(trim); } };
  trim(root);
  return root.children[0] || root;
}
