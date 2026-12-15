/**
 * BARS Foundry Bridge for Blockbench (Directed Games Authoring Kit, stage 1).
 *
 * Load in Blockbench (File > Plugins > Load Plugin from File), then use File > Export > Register with BARS Foundry.
 * The plugin exports the open model twice: the editable `.bbmodel` (JSON) and the binary `.glb` (encoding: binary,
 * animations on, embedded textures), publishes both with put_live_files, and calls the Council MCP tool
 * foundry_file_blockbench_register, which checks UVs, pivots and clip names and writes three linked Asset Foundry assets.
 *
 * The token is typed into the dialog and kept only in localStorage when "Remember" is checked; it never enters the
 * model or the exported files. Blockbench itself is GPL-3.0; models and exports made with it belong to their creator.
 */
(function () {
  'use strict';

  const PLUGIN_ID = 'bars_foundry_bridge';
  const DEFAULT_ENDPOINT = 'https://bars-engine.vercel.app/api/mcp';
  const TOKEN_KEY = 'bars-foundry-token';

  function mcp(endpoint, token, tool, args) {
    return fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } }),
    }).then(function (res) {
      if (!res.ok) {
        return res.text().then(function (body) {
          throw new Error('HTTP ' + res.status + ': ' + String(body).slice(0, 300));
        });
      }
      return res.json();
    }).then(function (body) {
      if (body.error) throw new Error(body.error.message || 'MCP error');
      const result = body.result || {};
      const text = (result.content && result.content[0] && result.content[0].text) || '';
      let parsed = null;
      try { parsed = JSON.parse(text); } catch (e) { parsed = null; }
      if (result.isError) {
        const message = parsed && typeof parsed === 'object'
          ? (parsed.message || JSON.stringify(parsed))
          : (text || 'tool error');
        throw new Error(message);
      }
      return parsed === null ? { text: text } : parsed;
    });
  }

  function toBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let out = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      out += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(out);
  }

  function asArrayBuffer(value) {
    if (value instanceof ArrayBuffer) return Promise.resolve(value);
    if (ArrayBuffer.isView(value)) return Promise.resolve(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
    if (value && typeof value.arrayBuffer === 'function') return value.arrayBuffer();
    if (typeof value === 'string') return Promise.resolve(new TextEncoder().encode(value).buffer);
    return Promise.reject(new Error('Blockbench did not return GLB bytes.'));
  }

  function openDialog() {
    new Dialog({
      id: 'bars_foundry_register',
      title: 'Register with BARS Foundry',
      width: 600,
      form: {
        endpoint: { label: 'Council MCP endpoint', type: 'text', value: DEFAULT_ENDPOINT },
        token: { label: 'Council token (not written to the model)', type: 'password', value: localStorage.getItem(TOKEN_KEY) || '' },
        remember: { label: 'Remember the token in this browser', type: 'checkbox', value: true },
        game: { label: 'Live game slug', type: 'text', value: 'blockbench', description: 'lowercase letters, digits and dashes' },
        id: { label: 'Asset id', type: 'text', value: (Project.name || 'model').toLowerCase().replace(/[^a-z0-9._-]+/g, '-') },
        label: { label: 'Asset label', type: 'text', value: Project.name || 'Blockbench model' },
        kind: {
          label: 'Foundry kind',
          type: 'select',
          options: { glb: 'glb', character: 'character', object: 'object', architecture: 'architecture', building: 'building', vegetation: 'vegetation', spirit: 'spirit' },
          value: 'glb',
        },
      },
      onConfirm: function (form) {
        const endpoint = String(form.endpoint || DEFAULT_ENDPOINT).trim();
        const token = String(form.token || '').trim();
        if (form.remember) localStorage.setItem(TOKEN_KEY, token); else localStorage.removeItem(TOKEN_KEY);
        if (!token) { Blockbench.showQuickMessage('A Council token is required', 3000); return false; }
        const slug = String(form.game || '').trim();
        const id = String(form.id || '').trim();
        const label = String(form.label || '').trim();
        if (!/^[a-z0-9][a-z0-9-]{0,47}$/.test(slug)) { Blockbench.showQuickMessage('Game slug must be lowercase letters, digits and dashes', 4000); return false; }
        if (!/^[a-z0-9][a-z0-9._-]{1,71}$/.test(id)) { Blockbench.showQuickMessage('Asset id: 2 to 72 lowercase letters, digits, dot, dash or underscore', 4000); return false; }
        if (!label) { Blockbench.showQuickMessage('An asset label is required', 3000); return false; }
        Blockbench.showQuickMessage('Exporting and registering with BARS Foundry...', 4000);
        Promise.resolve()
          .then(function () {
            const project = Codecs.project.compile({ raw: true });
            const bbText = typeof project === 'string' ? project : JSON.stringify(project);
            return Codecs.gltf.compile({ encoding: 'binary', animations: true, embed_textures: true }).then(function (glb) {
              return asArrayBuffer(glb).then(function (buffer) {
                return { bbText: bbText, glbBase64: toBase64(buffer) };
              });
            });
          })
          .then(function (files) {
            return mcp(endpoint, token, 'put_live_files', {
              files: [
                { path: slug + '/' + id + '.bbmodel', text: files.bbText },
                { path: slug + '/' + id + '.glb', base64: files.glbBase64 },
              ],
              by: 'blockbench',
            });
          })
          .then(function () {
            return mcp(endpoint, token, 'foundry_file_blockbench_register', {
              id: id,
              label: label,
              kind: form.kind || 'glb',
              bbmodel_path: '/live/' + slug + '/' + id + '.bbmodel',
              glb_path: '/live/' + slug + '/' + id + '.glb',
              tool_version: (typeof Blockbench !== 'undefined' && Blockbench.version) || undefined,
              by: 'blockbench',
            });
          })
          .then(function (result) {
            const findings = (result.checks && result.checks.findings) || [];
            const warnings = findings.filter(function (f) { return f.severity === 'warning'; });
            Blockbench.showMessageBox({
              title: 'Registered in BARS Foundry',
              message: [
                'GLB: ' + result.registered.glb,
                'Source: ' + result.registered.source,
                'Clips: ' + (result.registered.animation || 'none'),
                warnings.length ? 'Warnings: ' + warnings.map(function (f) { return f.message; }).join(' ') : 'No warnings.',
              ].join('\n'),
            });
          })
          .catch(function (err) {
            Blockbench.showMessageBox({ title: 'BARS Foundry registration failed', message: String((err && err.message) || err) });
          });
      },
    }).show();
  }

  Plugin.register(PLUGIN_ID, {
    title: 'BARS Foundry Bridge',
    author: 'bars-engine',
    description: 'Exports the open model as .bbmodel and .glb, then checks and registers both through the Council MCP foundry_file_blockbench_register tool.',
    icon: 'cloud_upload',
    version: '0.1.0',
    variant: 'both',
    min_version: '4.10.0',
    onload: function () {
      const action = new Action('bars_foundry_register', {
        name: 'Register with BARS Foundry',
        description: 'Export .bbmodel and .glb and register them in the Asset Foundry through Council MCP',
        icon: 'cloud_upload',
        click: openDialog,
      });
      MenuBar.addAction(action, 'file.export');
      this.action = action;
    },
    onunload: function () {
      if (this.action) this.action.delete();
    },
  });
})();
