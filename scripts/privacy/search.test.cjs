const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const file = path.join(__dirname, '../../fern/assets/privacy-search.js');
const source = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
const search = 'https://p6vyurbgg0-dsn.algolia.net/1/indexes/*/queries';
const searchToken = 'anonymous-12345678-1234-1234-1234-123456789abc';
const queryID = '0123456789abcdef0123456789abcdef';
const osanoConsentKey = 'osano_consentmanager';
const scopedKey = Buffer.from('a'.repeat(64) + new URLSearchParams({
  filters: 'domain:docs.vapi.ai AND authed:false AND NOT type:navigation',
  restrictIndices: 'fern_docs_search',
  validUntil: '9999999999'
})).toString('base64');
function authorized(url, apiKey = scopedKey) {
  const endpoint = new URL(url);
  endpoint.searchParams.set('x-algolia-application-id', 'P6VYURBGG0');
  endpoint.searchParams.set('x-algolia-api-key', apiKey);
  return endpoint.href;
}
const insights = authorized('https://insights.algolia.io/1/events');
const inputQuery = (query = 'voice', overrides = {}) => JSON.stringify({ requests: [{
  indexName: 'fern_docs_search', query, analytics: true, clickAnalytics: true,
  userToken: searchToken, analyticsTags: ['search-v2-dialog'], ...overrides
}] });
const resultClick = (options = {}) => JSON.stringify({ events: [{
  eventType: 'click', eventName: 'search-result-clicked', index: 'fern_docs_search',
  queryID, objectIDs: ['voice-page'], positions: [1], userToken: searchToken, ...options
}] });
function browser({ unavailableStorage = false, localValues } = {}) {
  const sent = [];
  const listeners = {};
  const cmpListeners = {};
  let response = { results: [] };
  let elapsed = 0;
  const dialog = {};
  const searchInput = value => ({ value, isConnected: true, matches: () => true, closest: () => dialog });
  let target = searchInput('');
  class Storage {
    constructor(values) { this.data = values ?? new Map([['algolia-user-token', 'old-user'], ['AlgoliaObjectQueryCache', '{}'], ['algolia-client-js-hosts', 'healthy'], ['ordinary', 'keep']]); }
    getItem(k) { return this.data.get(String(k)) ?? null; }
    setItem(k, v) { this.data.set(String(k), String(v)); }
    removeItem(k) { this.data.delete(String(k)); }
  }
  class XHR extends EventTarget {
    open(method, url) { this.url = url; this.readyState = 1; }
    setRequestHeader(name, value) { (this.headers ||= {})[name] = value; }
    send(body) { sent.push({ type: 'xhr', url: this.url, body, headers: this.headers }); }
    complete(value) {
      this.responseText = JSON.stringify(value);
      this.status = 200;
      this.readyState = 4;
      this.dispatchEvent(new Event('readystatechange'));
    }
    abort() { this.readyState = 0; }
    dispatchEvent(event) { this['on' + event.type]?.(event); return super.dispatchEvent(event); }
  }
  class Document {
    addEventListener(type, listener) { listeners[type] = listener; }
  }
  let cookie = '_ALGOLIA=old-user; ordinary=keep';
  Object.defineProperty(Document.prototype, 'cookie', {
    configurable: true,
    get: () => cookie,
    set: value => {
      const entry = value.split(';')[0];
      const [key] = entry.split('=');
      const others = cookie.split('; ').filter(part => !part.startsWith(key + '='));
      cookie = (value.includes('Max-Age=0') ? others : [...others, entry]).join('; ');
    }
  });
  const document = new Document();
  const navigator = { sendBeacon: (...args) => { sent.push({ type: 'beacon', args }); return true; } };
  const window = { location: new URL('https://docs.vapi.ai/overview'), localStorage: new Storage(localValues), sessionStorage: new Storage(), fetch: async (input, init) => { const req = new Request(input, init); sent.push({ type: 'fetch', url: req.url, body: await req.text(), headers: req.headers, signal: req.signal }); return Response.json(response); } };
  window.addEventListener = (type, listener) => { listeners[type] = listener; };
  window.Osano = (event, listener) => { cmpListeners[event] = listener; };
  if (unavailableStorage) for (const name of ['localStorage', 'sessionStorage']) Object.defineProperty(window, name, { get() { throw new Error('unavailable'); } });
  Object.assign(window, { navigator, document });
  const context = vm.createContext({ window, navigator, document, Document, Storage, XMLHttpRequest: XHR, URL, URLSearchParams, Request, Response, Headers, Event, atob, Date: { now: () => Date.now() + elapsed }, queueMicrotask, clearTimeout, setTimeout: (fn, delay, ...args) => {
    const timer = setTimeout(fn, delay, ...args);
    return delay >= 5000 ? timer.unref() : timer;
  } });
  vm.runInContext(source, context);
  return {
    window, document, navigator, XHR, sent, context,
    consent(analytics, ready = true) {
      window.vapiDocsConsent = { getSnapshot: () => ({ ready, analytics }) };
      listeners['fern-analytics-consent']();
    },
    saveConsent(analytics, record, { writeAfterCallback = false, saveCookie = false, saveLocalStorage = true } = {}) {
      const writeRecord = () => {
        if (saveLocalStorage) window.localStorage.setItem(osanoConsentKey, record);
        if (saveCookie) document.cookie = osanoConsentKey + '=' + record;
      };
      if (!writeAfterCallback) writeRecord();
      this.consent(analytics);
      cmpListeners.onConsentSaved?.({ ANALYTICS: analytics ? 'ACCEPT' : 'DENY' });
      if (writeAfterCallback) writeRecord();
    },
    storageEvent(key) { listeners.storage?.({ key, storageArea: window.localStorage }); },
    input(value, isTrusted = true) {
      target.value = value;
      listeners.input({ target, isTrusted });
    },
    replaceInput(value) {
      target.isConnected = false;
      target = searchInput(value);
    },
    pick(path = '/support') {
      const item = { matches: () => true, getAttribute: () => path, closest: () => dialog };
      listeners.click({ target: { closest: () => item }, isTrusted: true, type: 'click' });
    },
    advance(ms) { elapsed += ms; },
    response(value) { response = value; }
  };
}
test('native XHR search keeps ranking/auth inputs and disables every optional query identity', () => {
  const b = browser();
  const xhr = new b.XHR();
  xhr.open('POST', search + '?userToken=url-user&analytics=true&x-algolia-api-key=secret');
  xhr.setRequestHeader('X-Algolia-API-Key', 'scoped-key');
  xhr.send(JSON.stringify({ requests: [{ indexName: 'docs', query: 'voice', filters: 'lang:en', analytics: true, clickAnalytics: true, userToken: 'user', authenticatedUserToken: 'account', analyticsTags: ['tag'], params: 'query=voice&filters=lang%3Aen&userToken=hidden&analyticsTags=%5B%22tag%22%5D&analytics=true' }] }));
  const call = b.sent[0];
  const url = new URL(call.url);
  assert.equal(url.searchParams.get('analytics'), 'false');
  assert.equal(url.searchParams.has('userToken'), false);
  assert.equal(url.searchParams.get('x-algolia-api-key'), 'secret');
  const req = JSON.parse(call.body).requests[0];
  assert.equal(req.query, 'voice'); assert.equal(req.filters, 'lang:en');
  assert.equal(req.analytics, false); assert.equal(req.clickAnalytics, false);
  for (const key of ['userToken', 'authenticatedUserToken', 'analyticsTags']) assert.equal(key in req, false);
  const params = new URLSearchParams(req.params);
  assert.equal(params.get('query'), 'voice'); assert.equal(params.get('analytics'), 'false');
  assert.equal(params.has('userToken'), false); assert.equal(params.has('analyticsTags'), false);
  assert.equal(call.headers['X-Algolia-API-Key'], 'scoped-key');
});
test('fetch supports Request/init and retry hosts, and fails closed for unknown search bodies', async () => {
  const b = browser();
  const controller = new AbortController();
  await b.window.fetch(new Request(search.replace('-dsn.algolia.net', '-2.algolianet.com'), { method: 'POST', headers: { authorization: 'keep' }, body: JSON.stringify({ requests: [{ indexName: 'docs', params: { query: 'voice', userToken: 'user' } }] }), signal: controller.signal }));
  assert.equal(b.sent[0].headers.get('authorization'), 'keep');
  assert.equal(JSON.parse(b.sent[0].body).requests[0].params.analytics, false);
  await assert.rejects(b.window.fetch(search, { method: 'POST', body: 'unrecognized' }));
  assert.equal(b.sent.length, 1);
});
test('unattributed Insights beacon/fetch/XHR settle successfully without initiation, even after grant', async () => {
  const b = browser();
  const endpoint = 'https://insights.algolia.io/1/events';
  for (const analytics of [false, true]) {
    b.consent(analytics);
    assert.equal(b.navigator.sendBeacon(endpoint, '{}'), true);
    const response = await b.window.fetch(endpoint, { method: 'POST', body: '{}' });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).status, 200);
    const xhr = new b.XHR();
    const completed = new Promise(resolve => { xhr.onload = resolve; });
    xhr.open('POST', endpoint); xhr.send('{}');
    await completed;
    assert.equal(xhr.readyState, 4); assert.equal(xhr.status, 200);
    assert.equal(JSON.parse(xhr.responseText).status, 200);
  }
  assert.equal(b.sent.length, 0);
});
test('only audited optional storage is removed and blocked; host cache and ordinary storage survive', () => {
  const b = browser();
  for (const store of [b.window.localStorage, b.window.sessionStorage]) {
    for (const key of ['algolia-user-token', 'AlgoliaObjectQueryCache']) {
      assert.equal(store.data.has(key), false); store.setItem(key, 'new'); assert.equal(store.getItem(key), null); assert.equal(store.data.has(key), false);
    }
    assert.equal(store.getItem('ordinary'), 'keep'); assert.equal(store.getItem('algolia-client-js-hosts'), 'healthy');
  }
  assert.equal(b.document.cookie, 'ordinary=keep');
  b.document.cookie = '_ALGOLIA=again; path=/';
  assert.equal(b.document.cookie, 'ordinary=keep');
});
test('scoped-key identifier is stripped only on the exact same-origin endpoint', async () => {
  const b = browser();
  const key = 'https://docs.vapi.ai/api/fern-docs/search/v2/key';
  await b.window.fetch(key, { headers: { 'X-User-Token': 'user', authorization: 'Bearer necessary' } });
  assert.equal(b.sent[0].headers.has('X-User-Token'), false);
  assert.equal(b.sent[0].headers.get('authorization'), 'Bearer necessary');
  const xhr = new b.XHR(); xhr.open('GET', key); xhr.setRequestHeader('X-User-Token', 'user'); xhr.setRequestHeader('authorization', 'keep'); xhr.send();
  assert.equal(b.sent[1].headers['X-User-Token'], undefined); assert.equal(b.sent[1].headers.authorization, 'keep');
  await b.window.fetch('https://api.vapi.ai/api/fern-docs/search/v2/key', { headers: { 'X-User-Token': 'necessary' } });
  assert.equal(b.sent[2].headers.get('X-User-Token'), 'necessary');
});
test('unrelated Algolia endpoints, other applications and ordinary requests are untouched', async () => {
  const b = browser();
  for (const url of ['https://other-dsn.algolia.net/1/indexes/*/queries', 'https://p6vyurbgg0.algolia.net/1/keys', 'https://example.com/1/events']) {
    await b.window.fetch(url, { method: 'POST', body: 'original' });
    assert.equal(b.sent.at(-1).body, 'original');
  }
  assert.equal(b.navigator.sendBeacon('https://example.com/1/events', '{}'), true);
  assert.equal(b.sent.length, 4);
});
test('XHR reuse and abort do not retain local Insights response or endpoint classification', async () => {
  const b = browser();
  const xhr = new b.XHR();
  const complete = new Promise(resolve => { xhr.onload = resolve; });
  xhr.open('POST', 'https://insights.us.algolia.io/1/events'); xhr.send('{}'); await complete;
  xhr.open('POST', search); xhr.send('{"requests":[{"params":"query=voice"}]}');
  assert.equal(xhr.readyState, 1); assert.equal(JSON.parse(b.sent[0].body).requests[0].analytics, false);
  const completed = new Promise(resolve => { xhr.onload = resolve; });
  xhr.open('POST', 'https://insights.algolia.io/1/events'); xhr.send('{}'); await completed;
  xhr.abort(); xhr.open('POST', search); xhr.send('{"requests":[{"query":"voice"}]}'); assert.equal(xhr.readyState, 1);
  xhr.open('POST', 'https://example.com/ordinary'); xhr.send('untouched'); assert.equal(b.sent.at(-1).body, 'untouched');
  let loaded = false; xhr.onload = () => { loaded = true; };
  xhr.open('POST', 'https://insights.algolia.io/1/events'); xhr.send('{}'); xhr.abort();
  await new Promise(resolve => setTimeout(resolve, 5)); assert.equal(loaded, false);
});
test('fetch honors init overrides and URL encoded multiqueries', async () => {
  const b = browser();
  const input = new Request(search, { method: 'POST', headers: { authorization: 'original' }, body: '{"requests":[{"query":"original"}]}' });
  await b.window.fetch(input, { headers: { authorization: 'override' }, body: new URLSearchParams({ requests: JSON.stringify([{ query: 'override', userToken: 'remove' }]) }).toString() });
  assert.equal(b.sent[0].headers.get('authorization'), 'override');
  const req = JSON.parse(new URLSearchParams(b.sent[0].body).get('requests'))[0];
  assert.equal(req.query, 'override'); assert.equal(req.analytics, false); assert.equal('userToken' in req, false);
});
test('fetch consumes Request bodies once, preserves signals and removes all identity header aliases', async () => {
  const b = browser();
  const controller = new AbortController();
  const input = new Request(search, { method: 'POST', signal: controller.signal, headers: { 'X-Algolia-User-Token': 'user', 'X-Algolia-Authenticated-User-Token': 'account', 'X-Algolia-UserToken': 'alias', authorization: 'keep' }, body: '{"requests":[{"query":"voice"}]}' });
  await b.window.fetch(input);
  assert.equal(input.bodyUsed, true, 'match native fetch ownership of a Request body');
  assert.equal(b.sent[0].headers.get('authorization'), 'keep');
  for (const name of ['X-Algolia-User-Token', 'X-Algolia-Authenticated-User-Token', 'X-Algolia-UserToken']) assert.equal(b.sent[0].headers.has(name), false);
  controller.abort(); assert.equal(b.sent[0].signal.aborted, true);
});
test('reopening during local Insights completion does not dispatch stale load events', async () => {
  const b = browser(); const xhr = new b.XHR(); let loaded = false;
  xhr.onreadystatechange = () => { if (xhr.readyState === 4) { xhr.open('POST', search); xhr.send('{"requests":[{"query":"voice"}]}'); } };
  xhr.onload = () => { loaded = true; };
  xhr.open('POST', 'https://insights.algolia.io/1/events'); xhr.send('{}');
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(loaded, false); assert.equal(b.sent.length, 1); assert.equal(xhr.readyState, 1);
});
test('unavailable storage does not prevent transport enforcement; duplicate evaluation composes once', async () => {
  const b = browser({ unavailableStorage: true });
  const fetch = b.window.fetch; vm.runInContext(source, b.context); assert.equal(b.window.fetch, fetch);
  await b.window.fetch(search, { method: 'POST', body: '{"requests":[{"userToken":"remove"}]}' });
  assert.equal(JSON.parse(b.sent[0].body).requests[0].analytics, false);
});

test('only a fresh trusted input can enable an anonymous native search after late consent', async () => {
  const b = browser();
  const url = authorized(search);
  b.consent(true, false);
  b.input('voice');
  b.consent(true);
  const xhr = new b.XHR();
  xhr.open('POST', url);
  b.input('voice');
  xhr.send(inputQuery());
  await b.window.fetch(url, { method: 'POST', body: inputQuery('different') });
  b.input('voice', false);
  await b.window.fetch(url, { method: 'POST', body: inputQuery() });
  b.input('voice');
  await b.window.fetch(url, {
    method: 'POST', body: inputQuery(),
    headers: { 'X-Algolia-User-Token': 'unapproved-header', 'X-Algolia-API-Key': 'preserved' }
  });
  await b.window.fetch(url, {
    method: 'POST', body: inputQuery('voice', { authenticatedUserToken: 'person@example.test' }),
    headers: { 'X-Algolia-User-Token': 'unapproved-header' }
  });
  for (const call of b.sent.slice(0, -1)) {
    const query = JSON.parse(call.body).requests[0];
    assert.equal(query.analytics, false);
    assert.equal(query.clickAnalytics, false);
    assert.equal(query.userToken, undefined);
  }
  const last = b.sent.at(-1);
  assert.deepEqual(JSON.parse(last.body), JSON.parse(inputQuery()));
  assert.equal(last.headers.get('X-Algolia-User-Token'), null);
  assert.equal(b.sent.at(-2).headers.get('X-Algolia-API-Key'), 'preserved');
});

test('unknown or authenticated scoped keys retain search access with optional features denied', async () => {
  const b = browser();
  b.consent(true);
  b.input('voice');
  const rolesKey = Buffer.from('b'.repeat(64) + new URLSearchParams({
    filters: 'domain:docs.vapi.ai AND (authed:false OR roles:member)',
    restrictIndices: 'fern_docs_search',
    validUntil: '9999999999', userToken: 'member'
  })).toString('base64');
  for (const key of [rolesKey, 'unrecognized-key']) {
    await b.window.fetch(authorized(search, key), {
      method: 'POST', headers: { Authorization: 'Bearer necessary' }, body: inputQuery()
    });
    const call = b.sent.at(-1);
    assert.equal(new URL(call.url).searchParams.get('x-algolia-api-key'), key);
    assert.equal(call.headers.get('authorization'), 'Bearer necessary');
    assert.deepEqual(JSON.parse(call.body).requests[0], {
      indexName: 'fern_docs_search', query: 'voice', analytics: false, clickAnalytics: false
    });
  }
});

test('an Insights click must match a verified current result and a trusted selection', async () => {
  const b = browser();
  const response = { results: [{ query: 'voice', queryID, hits: [{ objectID: 'voice-page', pathname: '/support' }] }] };
  b.consent(false);
  const denied = new b.XHR();
  denied.open('POST', authorized(search));
  b.input('voice');
  denied.send(inputQuery());
  b.consent(true);
  denied.complete(response);
  b.pick();
  b.navigator.sendBeacon(insights, resultClick());
  assert.equal(b.sent.length, 1);
  b.input('voice');
  const allowed = new b.XHR();
  allowed.open('POST', authorized(search));
  allowed.send(inputQuery());
  allowed.complete(response);

  b.navigator.sendBeacon(insights, resultClick({ positions: [2] }));
  b.pick('/other');
  b.navigator.sendBeacon(insights, resultClick());
  assert.equal(b.sent.length, 2);
  b.pick();
  const caches = b.window.localStorage;
  const validCache = JSON.stringify({ 'fern_docs_search_voice-page': [queryID, Date.now()] });
  caches.setItem('AlgoliaObjectQueryCache', validCache);
  assert.equal(caches.getItem('AlgoliaObjectQueryCache'), validCache);
  b.navigator.sendBeacon(insights, resultClick({ authenticatedUserToken: 'account' }));
  const xhr = new b.XHR();
  xhr.open('POST', insights);
  xhr.setRequestHeader('X-Algolia-UserToken', 'account');
  xhr.send(resultClick());
  await b.window.fetch(insights, { method: 'POST', body: resultClick() });
  assert.deepEqual(b.sent.slice(2).map(call => call.type), ['beacon', 'xhr', 'fetch']);
  assert.deepEqual(JSON.parse(b.sent[2].args[1]), JSON.parse(resultClick()));
  assert.equal(b.sent[3].headers?.['X-Algolia-UserToken'], undefined);
  assert.deepEqual(JSON.parse(b.sent[4].body), JSON.parse(resultClick()));
  b.input('next');
  b.pick();
  b.navigator.sendBeacon(insights, resultClick());
  assert.equal(b.sent.length, 5);
  assert.equal(caches.getItem('AlgoliaObjectQueryCache'), null);
});

test('cached consented clicks require a fresh trusted edit for the matching query and expire', () => {
  const b = browser();
  const secondID = '1123456789abcdef0123456789abcdef';
  const hit = { objectID: 'voice-page', pathname: '/support', title: 'Same result' };
  function respond(query, id) {
    b.input(query);
    const xhr = new b.XHR();
    xhr.open('POST', authorized(search));
    xhr.send(inputQuery(query));
    xhr.complete({ results: [{ query, queryID: id, hits: [hit] }] });
  }
  function click(id) {
    b.pick();
    b.navigator.sendBeacon(insights, resultClick({ queryID: id }));
  }
  b.consent(true);
  respond('voice', queryID);
  respond('other query', secondID);
  b.replaceInput('voice');
  click(queryID);
  b.input('voice', false);
  click(queryID);
  assert.equal(b.sent.length, 2);

  b.input('voice'); // Fern serves the previously consented response from memory.
  b.advance(6000);
  click(secondID);
  assert.equal(b.sent.length, 2);
  click(queryID);
  click(queryID);
  assert.deepEqual(b.sent.slice(2).map(call => JSON.parse(call.args[1]).events[0].queryID), [queryID, queryID]);

  b.advance(2 * 60 * 1000);
  b.input('voice');
  click(queryID);
  assert.equal(b.sent.length, 4);
  respond('other query', secondID);
  b.consent(false);
  b.consent(true);
  b.input('other query');
  click(secondID);
  assert.equal(b.sent.length, 5);
});

test('withdrawal rejects asynchronously read search/Insights and a pending response, including on regrant', async () => {
  const b = browser();
  b.consent(true);
  b.input('voice');
  const caches = b.window.localStorage;
  caches.setItem('algolia-user-token', JSON.stringify(searchToken));
  assert.equal(caches.getItem('algolia-user-token'), JSON.stringify(searchToken));
  caches.setItem('algolia-user-token', JSON.stringify('somebody@example.test'));
  assert.equal(caches.getItem('algolia-user-token'), JSON.stringify(searchToken));
  const queries = { results: [{ query: 'voice', queryID, hits: [{ objectID: 'voice-page', pathname: '/support' }] }] };
  b.response(queries);
  await b.window.fetch(authorized(search), { method: 'POST', body: inputQuery() });
  const xhr = new b.XHR();
  xhr.open('POST', authorized(search));
  xhr.send(inputQuery());
  b.pick();
  const click = b.window.fetch(insights, { method: 'POST', body: resultClick() });
  const searchRequest = b.window.fetch(authorized(search), { method: 'POST', body: inputQuery() });
  b.consent(false);
  b.consent(true);
  xhr.complete(queries);
  assert.equal((await click).status, 200);
  await searchRequest;
  b.pick();
  b.navigator.sendBeacon(insights, resultClick());
  assert.equal(b.sent.length, 3);
  assert.equal(JSON.parse(b.sent[2].body).requests[0].analytics, false);
  assert.equal(caches.getItem('algolia-user-token'), null);
  assert.equal(caches.getItem('algolia-client-js-hosts'), 'healthy');
});

test('checks the current shared Osano record before dispatching search and Insights in a stale tab', async () => {
  const localValues = new Map([[osanoConsentKey, 'accepted'], ['algolia-client-js-hosts', 'healthy']]);
  const b = browser({ localValues });
  b.consent(true);
  b.input('voice');
  b.response({ results: [{ query: 'voice', queryID, hits: [{ objectID: 'voice-page', pathname: '/support' }] }] });
  await b.window.fetch(authorized(search), { method: 'POST', body: inputQuery() });
  assert.equal(JSON.parse(b.sent[0].body).requests[0].analytics, true);
  b.pick();
  const pendingClick = b.window.fetch(insights, { method: 'POST', body: resultClick() });

  localValues.set(osanoConsentKey, 'peer withdrew');

  assert.equal((await pendingClick).status, 200);
  assert.equal(b.sent.length, 1);
  b.input('next');
  await b.window.fetch(authorized(search), { method: 'POST', body: inputQuery('next') });
  assert.deepEqual(JSON.parse(b.sent[1].body).requests[0], {
    indexName: 'fern_docs_search', query: 'next', analytics: false, clickAnalytics: false
  });
  assert.equal(localValues.get('algolia-client-js-hosts'), 'healthy');
});

test('refreshes the Osano record after a local save that leaves Analytics granted', async () => {
  const b = browser();
  b.consent(false);
  b.saveConsent(true, 'accepted');
  b.input('voice');
  await b.window.fetch(authorized(search), { method: 'POST', body: inputQuery() });
  b.saveConsent(true, 'only Marketing changed');
  b.input('next');
  await b.window.fetch(authorized(search), { method: 'POST', body: inputQuery('next') });
  assert.equal(JSON.parse(b.sent[0].body).requests[0].analytics, true);
  assert.equal(JSON.parse(b.sent[1].body).requests[0].analytics, true);
});

test('preserves the first grant when Osano saves its local record after notifying listeners', async () => {
  const b = browser();
  b.consent(false);
  b.saveConsent(true, 'accepted', { writeAfterCallback: true, saveCookie: true });
  b.input('voice');
  await b.window.fetch(authorized(search), { method: 'POST', body: inputQuery() });
  assert.equal(JSON.parse(b.sent[0].body).requests[0].analytics, true);

  b.saveConsent(true, 'marketing-edited', { writeAfterCallback: true, saveCookie: true });
  b.input('next');
  await b.window.fetch(authorized(search), { method: 'POST', body: inputQuery('next') });
  assert.equal(JSON.parse(b.sent[1].body).requests[0].analytics, true);
});

test('does not treat a peer record write as part of a local Analytics save', async () => {
  const localValues = new Map();
  const b = browser({ localValues });
  b.consent(false);
  b.saveConsent(true, 'accepted', { writeAfterCallback: true, saveCookie: true });
  localValues.set(osanoConsentKey, 'peer withdrew');
  b.input('voice');
  await b.window.fetch(authorized(search), { method: 'POST', body: inputQuery() });
  assert.equal(JSON.parse(b.sent[0].body).requests[0].analytics, false);
});

test('a confirmed local cookie write cannot adopt a peer localStorage record', async () => {
  const localValues = new Map([[osanoConsentKey, 'accepted']]);
  const b = browser({ localValues });
  b.consent(true);
  localValues.set(osanoConsentKey, 'peer withdrew');
  b.saveConsent(true, 'cookie-only-save', { writeAfterCallback: true, saveCookie: true, saveLocalStorage: false });
  b.input('voice');
  await b.window.fetch(authorized(search), { method: 'POST', body: inputQuery() });
  assert.equal(JSON.parse(b.sent[0].body).requests[0].analytics, false);
});

test('a peer save pauses optional search until a new document can settle the shared consent', async () => {
  const localValues = new Map([[osanoConsentKey, 'accepted']]);
  const b = browser({ localValues });
  b.consent(true);
  localValues.set(osanoConsentKey, 'only Marketing changed in another tab');
  b.storageEvent(osanoConsentKey);
  b.input('voice');
  await b.window.fetch(authorized(search), { method: 'POST', body: inputQuery() });
  assert.equal(JSON.parse(b.sent[0].body).requests[0].analytics, false);
  const next = browser({ localValues });
  next.consent(true);
  next.input('voice');
  await next.window.fetch(authorized(search), { method: 'POST', body: inputQuery() });
  assert.equal(JSON.parse(next.sent[0].body).requests[0].analytics, true);
});

test('unreadable consent storage keeps necessary search available and unattributed', async () => {
  const b = browser({ unavailableStorage: true });
  b.consent(true);
  b.input('voice');
  await b.window.fetch(authorized(search), { method: 'POST', body: inputQuery() });
  assert.deepEqual(JSON.parse(b.sent[0].body).requests[0], {
    indexName: 'fern_docs_search', query: 'voice', analytics: false, clickAnalytics: false
  });
});

test('the guard parses in browsers without ES2020 syntax', () => {
  // A parse failure installs none of the guards, so Fern's Algolia client
  // would run unguarded. Optional chaining and nullish coalescing are ES2020.
  assert.doesNotMatch(source, /\?\.(?!\d)|\?\?/);
  assert.doesNotMatch(source, /Object\.hasOwn\(|queueMicrotask\(/);
});
