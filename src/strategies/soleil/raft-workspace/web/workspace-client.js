/** Selection belongs to this browser tab. Every operation carries its workspace ID. */
export class WorkspaceSession {
  constructor({ fetch: request = globalThis.fetch.bind(globalThis), connectEvents = url => new EventSource(url), onState = () => {}, onReset = () => {}, onConnection = () => {} } = {}) {
    this.request = request;
    this.connectEvents = connectEvents;
    this.onState = onState;
    this.onReset = onReset;
    this.onConnection = onConnection;
    this.id = '';
    this.state = null;
    this.version = 0;
    this.revision = 0;
    this.composers = new Map();
  }

  composer(id = this.id) {
    if (!this.composers.has(id)) this.composers.set(id, { text: '', uploads: [], uploading: false, sending: false, questions: new Map() });
    return this.composers.get(id);
  }

  url(path, id = this.id) {
    if (typeof id !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(id)) throw new Error('工作区不存在，请重新选择');
    if (!path.startsWith('/api/')) throw new Error('工作区请求路径无效');
    return `/api/workspaces/${encodeURIComponent(id)}/${path.slice(5)}`;
  }

  isCurrent(id, version = this.version) { return this.id === id && this.version === version; }

  accept(state, id) {
    this.state = state;
    this.revision++;
    this.onState(state, id);
  }

  close() {
    this.version++;
    this.controller?.abort();
    this.stream?.close();
    this.stream = null;
  }

  async select(id) {
    this.close();
    const version = this.version, controller = new AbortController();
    this.controller = controller;
    this.id = id;
    this.state = null;
    this.revision = 0;
    this.onReset(id);
    this.onConnection('connecting', id);
    try {
      const response = await this.request(this.url('/api/state'), { signal: controller.signal });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || '无法读取工作区');
      if (!this.isCurrent(id, version)) return { active: false, workspaceId: id };
      this.accept(data, id);
      const stream = this.connectEvents(this.url('/api/events'));
      this.stream = stream;
      stream.onopen = () => { if (this.isCurrent(id, version)) this.onConnection('connected', id); };
      stream.onerror = () => { if (this.isCurrent(id, version)) this.onConnection('reconnecting', id); };
      stream.addEventListener('state', event => {
        if (!this.isCurrent(id, version)) return;
        let data;
        try { data = JSON.parse(event.data); }
        catch { this.onConnection('reconnecting', id); return; }
        this.accept(data, id);
      });
      return { data, active: true, workspaceId: id };
    } catch (error) {
      if (!this.isCurrent(id, version) || controller.signal.aborted) return { active: false, workspaceId: id };
      this.onConnection('failed', id);
      throw error;
    }
  }

  async post(path, body = {}) {
    const id = this.id, version = this.version, revision = this.revision;
    const response = await this.request(this.url(path, id), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || '请求失败');
    const active = this.isCurrent(id, version);
    // A live completion may already be newer than this POST's queued snapshot.
    if (active && revision === this.revision) this.accept(data, id);
    return { data, active, workspaceId: id };
  }

  async createWorkspace(name, { onCreated = () => {}, select = id => this.select(id) } = {}) {
    const id = this.id, version = this.version;
    const response = await this.request('/api/workspaces', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || '无法创建工作区');
    onCreated(data);
    // Browser Back or a newer selection must win over this earlier request.
    if (this.isCurrent(id, version)) await select(data.workspace.id);
    return data;
  }
}
