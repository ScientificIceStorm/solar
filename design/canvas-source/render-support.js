// Minimal stand-in for the design canvas runtime, enough to render artboards
// to images: {{holes}}, sc-for, sc-if, dc-import, helmet. No interaction.
(function () {
  class DCLogic {
    constructor(props) {
      this.props = props || {};
      this.state = {};
    }
    setState() {}
    forceUpdate() {}
  }

  const literal = (raw) => {
    const s = raw.trim();
    if (s === 'true') return { ok: true, v: true };
    if (s === 'false') return { ok: true, v: false };
    if (s === 'null') return { ok: true, v: null };
    if (/^-?\d+(\.\d+)?$/.test(s)) return { ok: true, v: Number(s) };
    if (/^'.*'$|^".*"$/.test(s)) return { ok: true, v: s.slice(1, -1) };
    return { ok: false };
  };

  const lookup = (path, scope) => {
    const lit = literal(path);
    if (lit.ok) return lit.v;
    let cur = scope;
    for (const part of path.trim().split('.')) {
      if (cur == null) return undefined;
      cur = cur[part];
    }
    return cur;
  };

  const whole = /^\s*\{\{([^}]+)\}\}\s*$/;
  const interp = (text, scope) =>
    text.replace(/\{\{([^}]+)\}\}/g, (_, p) => {
      const v = lookup(p, scope);
      return v == null ? '' : String(v);
    });

  const sources = {};
  async function load(name) {
    if (!sources[name]) {
      sources[name] = fetch(name).then((r) => r.text());
    }
    const text = await sources[name];
    const doc = new DOMParser().parseFromString(text, 'text/html');
    return {
      template: doc.querySelector('x-dc'),
      script: doc.querySelector('script[data-dc-script]'),
    };
  }

  function makeVals(script, props) {
    if (!script) return {};
    let defaults = {};
    try {
      const declared = JSON.parse(script.getAttribute('data-props') || '{}');
      for (const [k, spec] of Object.entries(declared)) {
        if (spec && typeof spec === 'object' && 'default' in spec && !(k in props)) {
          defaults[k] = spec.default;
        }
      }
    } catch (e) {}
    const all = Object.assign({}, defaults, props);
    const Component = new Function('DCLogic', script.textContent + '\nreturn Component;')(DCLogic);
    const inst = new Component(all);
    if (!inst.props || inst.props !== all) inst.props = Object.assign({}, all, inst.props);
    return inst.renderVals ? inst.renderVals() : {};
  }

  async function renderChildren(parent, scope, out) {
    for (const child of Array.from(parent.childNodes)) {
      await renderNode(child, scope, out);
    }
  }

  async function renderNode(node, scope, out) {
    if (node.nodeType === Node.TEXT_NODE) {
      out.appendChild(document.createTextNode(interp(node.textContent, scope)));
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const tag = node.tagName.toLowerCase();
    if (tag === 'helmet') {
      for (const child of Array.from(node.children)) {
        document.head.appendChild(child.cloneNode(true));
      }
      return;
    }
    if (tag === 'sc-for') {
      const m = whole.exec(node.getAttribute('list') || '');
      const list = m ? lookup(m[1], scope) : [];
      const as = node.getAttribute('as') || 'item';
      let i = 0;
      for (const item of list || []) {
        await renderChildren(node, Object.assign({}, scope, { [as]: item, $index: i++ }), out);
      }
      return;
    }
    if (tag === 'sc-if') {
      const m = whole.exec(node.getAttribute('value') || '');
      if (m && lookup(m[1], scope)) await renderChildren(node, scope, out);
      return;
    }
    if (tag === 'dc-import') {
      const props = {};
      for (const attr of Array.from(node.attributes)) {
        if (attr.name === 'name' || attr.name.startsWith('hint-')) continue;
        const key = attr.name.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        const m = whole.exec(attr.value);
        props[key] = m ? lookup(m[1], scope) : attr.value;
      }
      await renderComponent(node.getAttribute('name') + '.dc.html', props, out);
      return;
    }
    const isSvg = node.namespaceURI === 'http://www.w3.org/2000/svg';
    const el = isSvg
      ? document.createElementNS('http://www.w3.org/2000/svg', node.tagName)
      : document.createElement(tag);
    for (const attr of Array.from(node.attributes)) {
      if (/^on/i.test(attr.name)) continue;
      const m = whole.exec(attr.value);
      let value = m ? lookup(m[1], scope) : interp(attr.value, scope);
      if (typeof value === 'function') continue;
      if (value === false || value == null) continue;
      if (typeof value === 'string' && value.includes('/_blob/')) value = 'field.jpg';
      el.setAttribute(attr.name, value === true ? '' : String(value));
    }
    if (tag === 'textarea' || tag === 'input') {
      if (node.textContent) el.textContent = interp(node.textContent, scope);
    }
    out.appendChild(el);
    if (tag !== 'textarea') await renderChildren(node, scope, el);
  }

  async function renderComponent(file, props, out) {
    const { template, script } = await load(file);
    if (!template) return;
    const vals = makeVals(script, props || {});
    await renderChildren(template, vals, out);
  }

  window.addEventListener('DOMContentLoaded', async () => {
    const template = document.querySelector('x-dc');
    const script = document.querySelector('script[data-dc-script]');
    const holder = document.createElement('div');
    const vals = makeVals(script, {});
    await renderChildren(template, vals, holder);
    template.remove();
    document.body.prepend(...holder.childNodes);
    await document.fonts.ready;
    document.body.setAttribute('data-ready', '1');
  });
})();
