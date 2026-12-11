// Fern's Algolia integration has no public pre-initialization opt-out.
// Audit the search UI, scoped keys, transports, and storage on renderer upgrades.
(function () {
  if (window.__vapiDocsSearchPrivacy) return;
  window.__vapiDocsSearchPrivacy = true;
  var appId = 'p6vyurbgg0';
  var indexName = 'fern_docs_search';
  var searchInput = '#fern-search-dialog input[data-testid="search-input"][data-cmdk-input]';
  var searchItem = '#fern-search-dialog a[data-cmdk-item]';
  var optional = /^(?:x-algolia-)?(?:user-?token|authenticated-?user-?token|analytics-?tags)$/i;
  var analyticsFlags = /^(?:analytics|clickAnalytics)$/i;
  var keys = ['algolia-user-token', 'AlgoliaObjectQueryCache'];
  var osanoConsentKey = 'osano_consentmanager';
  var watchingConsentSaves = false;
  var localConsentWrites;
  var grant;
  var withdrawn = false;
  var input;
  var inputExpiry;
  var selection;
  var results = new Map();
  var resultLifetime = 2 * 60 * 1000;
  var success = JSON.stringify({ status: 200, message: 'OK' });
  function savedOsanoCookie() {
    return document.cookie.split(/;\s*/).find(function (part) {
      return part.startsWith(osanoConsentKey + '=');
    });
  }
  function savedOsanoConsent() {
    try {
      return [window.localStorage.getItem(osanoConsentKey), savedOsanoCookie()];
    } catch (_) { return; }
  }
  function consent() {
    var state = window.vapiDocsConsent && window.vapiDocsConsent.getSnapshot();
    if (state && state.ready === true && state.analytics === true && !withdrawn) {
      // The CMP snapshot can lag behind a save in another tab. Opaque saved
      // records invalidate the grant, including before a storage event arrives.
      var saved = savedOsanoConsent();
      if (saved && (!grant || (grant.saved[0] === saved[0] && grant.saved[1] === saved[1]))) {
        if (!grant) grant = { saved: saved };
        return grant;
      }
      withdrawn = true;
    }
    if (grant) {
      withdrawn = true;
      grant = selection = undefined;
      clearInput();
      results.forEach(function (_, id) { forgetResult(id); });
      clearStorage();
    }
  }
  function clearInput() {
    clearTimeout(inputExpiry);
    if (input) input.value = undefined;
    input = undefined;
  }
  function writesInCurrentTask() {
    if (!localConsentWrites) {
      var writes = localConsentWrites = { values: [] };
      Promise.resolve().then(function () {
        if (localConsentWrites === writes) localConsentWrites = undefined;
      });
    }
    return localConsentWrites;
  }
  function consentRecordWritten(index, value) {
    if (!grant) return;
    var writes = writesInCurrentTask();
    writes.values[index] = value;
    if (writes.confirmed) grant.saved[index] = value;
  }
  function localConsentSync() {
    if (!watchingConsentSaves && typeof window.Osano === 'function') {
      watchingConsentSaves = true;
      window.Osano('onConsentSaved', function (decision) {
        if (withdrawn) return;
        try {
          var cm = window.Osano.cm;
          var current = decision || (cm && cm.getConsent());
          if (current && current.ANALYTICS === 'ACCEPT' && current['OPT-OUT'] !== 'ACCEPT'
            && current.OPT_OUT !== 'ACCEPT' && navigator.globalPrivacyControl !== true) {
            // Osano may persist immediately before or after the saved callback.
            // Use only record components written by this document in this task.
            var writes = writesInCurrentTask();
            writes.confirmed = true;
            if (grant) writes.values.forEach(function (value, index) { grant.saved[index] = value; });
          }
        } catch (_) { /* The next dispatch checks the original record. */ }
      });
    }
    var state = window.vapiDocsConsent && window.vapiDocsConsent.getSnapshot();
    if (!grant || !(state && state.analytics)) consent();
  }
  window.addEventListener('fern-analytics-consent', localConsentSync);
  window.addEventListener('storage', function (event) {
    if (event.key === osanoConsentKey || event.key === null) consent();
  });
  document.addEventListener('input', function (event) {
    if (!event.target.matches || !event.target.matches(searchInput)) return;
    clearStorage(['AlgoliaObjectQueryCache']);
    clearInput();
    var active = consent();
    var value = event.target.value;
    if (!event.isTrusted || !active || !value.trim() || value.length > 100) return;
    // Limit optional query dispatch to Fern's debounce and transport retries.
    // A result selection can happen later while this edit is still active.
    input = { grant: active, target: event.target, value: value, editedAt: Date.now() };
    inputExpiry = setTimeout(clearInput, resultLifetime);
  }, true);
  function select(event) {
    if (!event.isTrusted || !event.target.closest) return;
    var item = event.target.closest(searchItem);
    if (event.type === 'keydown') {
      if (event.key !== 'Enter' || event.repeat) return;
      if (!item && event.target.matches(searchInput)) {
        item = document.getElementById(event.target.getAttribute('aria-activedescendant'))
          || event.target.closest('#fern-search-dialog').querySelector('a[data-cmdk-item][aria-selected="true"]');
      }
    }
    if (!item || !item.matches(searchItem) || !currentEdit(input)
      || item.closest('#fern-search-dialog') !== input.target.closest('#fern-search-dialog')) return;
    var path = resultPath(item.getAttribute('href'));
    if (!path) return;
    var action = { grant: input.grant, path: path, input: input };
    selection = action;
    // The browser may run microtasks between native event listeners.
    setTimeout(function () { if (selection === action) selection = undefined; }, 0);
  }
  document.addEventListener('click', select, true);
  document.addEventListener('keydown', select, true);

  function resultPath(value) {
    if (!value) return;
    try {
      var url = new URL(value, window.location.href);
      return url.pathname + url.hash;
    } catch (_) { return; }
  }
  function anonymousToken(value) {
    return typeof value === 'string' && /^anonymous-(?:user-)?[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
  }
  function publicKey(url) {
    var credentials = new URLSearchParams();
    for (var entry of url.searchParams) {
      var name = entry[0].toLowerCase();
      if (!/^x-algolia-(api-key|application-id|agent)$/.test(name) || credentials.has(name)) return false;
      credentials.append(name, entry[1]);
    }
    var key = credentials.get('x-algolia-api-key');
    var application = credentials.get('x-algolia-application-id');
    if (!application || application.toLowerCase() !== appId || !key || key.length > 512) return false;
    try {
      var decoded = atob(key);
      if (!/^[0-9a-f]{64}/.test(decoded)) return false;
      var scope = new URLSearchParams(decoded.slice(64));
      return Array.from(scope).length === 3
        && scope.get('filters') === 'domain:docs.vapi.ai AND authed:false AND NOT type:navigation'
        && scope.get('restrictIndices') === indexName
        && /^\d+$/.test(scope.get('validUntil'));
    } catch (_) { return false; }
  }
  function target(input) {
    try {
      var url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, window.location.href);
      var host = url.hostname.toLowerCase();
      if (url.origin === window.location.origin && url.pathname === '/api/fern-docs/search/v2/key') return { url: url, key: true };
      if (url.protocol !== 'https:' || url.port) return { url: url };
      if (/^(insights|insights\.(us|de))\.algolia\.io$/.test(host) && url.pathname === '/1/events') return { url: url, insights: true };
      if (/^p6vyurbgg0(?:-dsn)?\.algolia\.net$|^p6vyurbgg0-[123]\.algolianet\.com$/.test(host) && /^\/1\/indexes\/[^/]+\/(queries|query)$/.test(url.pathname)) return { url: url, search: true };
      return { url: url };
    } catch (_) { return {}; }
  }
  function object(value, action, admitted) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Unsupported Algolia search encoding');
    if ('requests' in value) {
      if (!Array.isArray(value.requests)) throw new TypeError('Unsupported Algolia search encoding');
      Object.keys(value).forEach(function (name) {
        if (optional.test(name) || analyticsFlags.test(name)) delete value[name];
      });
      value.requests = value.requests.map(function (request) { return object(request, action, admitted); });
      if ('params' in value) value.params = scrubParameters(value.params);
    } else {
      // The audited Fern client uses flat JSON in its multiquery POST body.
      // Other supported search encodings retain the deny path.
      var eligible = action && !('params' in value) && value.indexName === indexName && !value.type
        && value.query === action.value && anonymousToken(value.userToken) && value.analytics === true;
      admitted.push(eligible && value.clickAnalytics === true ? value.userToken : null);
      scrubObject(value, eligible);
      if ('params' in value) value.params = scrubParameters(value.params);
    }
    return value;
  }
  function scrubParameters(value) {
    if (typeof value === 'string') return parameters(value).toString();
    return object(value, undefined, []);
  }
  function scrubObject(value, eligible) {
    Object.keys(value).forEach(function (name) {
      if (optional.test(name) && (!eligible || (name !== 'userToken' && name !== 'analyticsTags'))) delete value[name];
      if (analyticsFlags.test(name) && name !== 'analytics' && name !== 'clickAnalytics') delete value[name];
    });
    if (!eligible) value.analytics = value.clickAnalytics = false;
    return value;
  }
  function parameters(value) {
    var params = new URLSearchParams(value);
    Array.from(params.keys()).forEach(function (name) {
      if (optional.test(name) || analyticsFlags.test(name)) params.delete(name);
    });
    params.set('analytics', 'false');
    params.set('clickAnalytics', 'false');
    if (params.has('params')) params.set('params', parameters(params.get('params')).toString());
    if (params.has('requests')) params.set('requests', JSON.stringify(JSON.parse(params.get('requests')).map(function (value) { return object(value, undefined, []); })));
    return params;
  }
  function body(value, action, admitted) {
    if (value == null || value === '') return value;
    if (value instanceof URLSearchParams) return parameters(value);
    if (typeof value !== 'string') throw new TypeError('Unsupported Algolia search encoding');
    try {
      var decoded = JSON.parse(value);
      if (action && (!Array.isArray(decoded && decoded.requests) || decoded.requests.some(function (request) {
        return request && Object.prototype.hasOwnProperty.call(request, 'requests');
      }))) action = undefined;
      return JSON.stringify(object(decoded, action, admitted));
    }
    catch (error) {
      // The pinned client sends JSON. Also support documented form parameters;
      // an unknown future encoding must not silently restore optional collection.
      if (!value.includes('=') || /^[\s]*[\[{]/.test(value)) throw error;
      return parameters(value).toString();
    }
  }
  function captureSearch(info, method) {
    // Fern supplies search parameters in the body and authorization in the URL.
    if (currentSearch(input) && method === 'POST' && info.url.pathname === '/1/indexes/*/queries' && publicKey(info.url)) return input;
  }
  function searchURL(info, action) {
    if (!action) info.url.search = parameters(info.url.search).toString();
    return info.url.href;
  }
  function optionalHeader(name) { return optional.test(name) || /^x-(user-token|authenticated-user-token)$/i.test(name); }
  function credentialHeader(name) { return /^(authorization|x-algolia-(api-key|application-id))$/i.test(name); }
  function currentEdit(action) {
    return action && action === input && action.grant === consent() && Date.now() - action.editedAt < resultLifetime
      && action.target.isConnected && action.target.value === action.value;
  }
  function currentSearch(action) { return currentEdit(action) && Date.now() - action.editedAt < 5000; }
  function forgetResult(id) {
    var result = results.get(id);
    if (result) clearTimeout(result.expiry);
    results.delete(id);
  }
  function knownResult(id) {
    var result = results.get(id);
    if (result && Date.now() < result.deadline) return result;
    if (result) forgetResult(id);
  }
  function remember(action, admitted, response) {
    if (!currentSearch(action) || !Array.isArray(response && response.results)) return;
    response.results.forEach(function (result, index) {
      var token = admitted[index];
      var id = result && result.queryID;
      if (!token || !result || result.query !== action.value || !/^[0-9a-f]{32}$/i.test(id) || !Array.isArray(result.hits)) return;
      var hits = new Map();
      var offset = Math.max(0, (result.page || 0) * (result.hitsPerPage || 0));
      result.hits.slice(0, 100).forEach(function (hit, position) {
        if (hit && typeof hit.objectID === 'string' && typeof hit.pathname === 'string') {
          hits.set(hit.objectID, { position: offset + position + 1, path: resultPath(hit.pathname + (hit.hash || '')) });
        }
      });
      // Fern caches results before our transport sees the request. Retain only
      // admitted IDs so a fresh edit can select a cached consented result.
      forgetResult(id);
      if (results.size >= 16) forgetResult(results.keys().next().value);
      var expiry = setTimeout(forgetResult, resultLifetime, id);
      results.set(id, { hits: hits, token: token, query: action.value, deadline: Date.now() + resultLifetime, expiry: expiry });
    });
  }
  function insights(info, data, action) {
    if (!action || action.grant !== consent() || !publicKey(info.url) || typeof data !== 'string') return;
    try {
      var events = JSON.parse(data).events;
      if (!Array.isArray(events) || events.length !== 1) return;
      var event = events[0];
      var result = knownResult(event.queryID);
      var hit = result && event.objectIDs ? result.hits.get(event.objectIDs[0]) : undefined;
      if (!result || result.query !== action.input.value || event.eventName !== 'search-result-clicked' || event.eventType !== 'click'
        || event.index !== indexName || event.userToken !== result.token
        || !Array.isArray(event.objectIDs) || event.objectIDs.length !== 1
        || !Array.isArray(event.positions) || event.positions.length !== 1
        || !hit || hit.position !== event.positions[0] || hit.path !== action.path) return;
      return JSON.stringify({ events: [{
        eventName: event.eventName, eventType: event.eventType, index: event.index,
        queryID: event.queryID, userToken: event.userToken, objectIDs: event.objectIDs,
        positions: event.positions,
        algoliaSource: Array.isArray(event.algoliaSource) && event.algoliaSource.length === 1
          && event.algoliaSource[0] === 'instantsearch' ? event.algoliaSource : undefined
      }] });
    } catch (_) { return; }
  }
  if (typeof window.fetch === 'function') {
    var fetch = window.fetch;
    window.fetch = function (input, init) {
      var info = target(input);
      if (!info.search && !info.key && !info.insights) return fetch.call(this, input, init);
      var receiver = this;
      var picked = selection;
      var action = info.search && captureSearch(info, String((init && init.method) || (input && input.method) || 'GET').toUpperCase());
      return (async function () {
        if (info.insights && !picked) return localFetchResponse();
        var request = new Request(input instanceof Request ? input : info.url.href, init);
        var headers = new Headers(request.headers);
        var hasOtherCredentials = Array.from(headers.keys()).some(credentialHeader);
        if (info.key) headers.delete('X-User-Token');
        if (info.search || info.insights) Array.from(headers.keys()).forEach(function (name) { if (optionalHeader(name)) headers.delete(name); });
        var data = (info.search || info.insights) && request.method !== 'GET' && request.method !== 'HEAD'
          ? await request.clone().text() : undefined;
        if (info.insights) {
          data = !hasOtherCredentials && request.method === 'POST' && insights(info, data, picked);
          return data ? fetch.call(receiver, new Request(request, { headers: headers, body: data })) : localFetchResponse();
        }
        action = !hasOtherCredentials && currentSearch(action) && data ? action : undefined;
        var admitted = [];
        var next = new Request(info.search ? searchURL(info, action) : info.url.href, request);
        var options = { headers: headers };
        if (data !== undefined) options.body = body(data, action, admitted);
        var response = await fetch.call(receiver, new Request(next, options));
        if (response.ok && admitted.some(Boolean)) {
          try { remember(action, admitted, await response.clone().json()); } catch (_) { /* Results still go to Fern. */ }
        }
        return response;
      })();
    };
  }
  function localFetchResponse() {
    return new Response(success, { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (navigator && typeof navigator.sendBeacon === 'function') {
    var beacon = navigator.sendBeacon;
    navigator.sendBeacon = function (url, data) {
      var info = target(url);
      if (info.insights) {
        data = insights(info, data, selection);
        if (!data) return true; // Accepted locally: do not trigger SDK fallback.
      }
      return beacon.call(this, url, data);
    };
  }
  if (typeof XMLHttpRequest !== 'undefined') {
    var targets = new WeakMap();
    var localResponses = new WeakSet();
    function clearLocalResponse(xhr) {
      if (!localResponses.has(xhr)) return;
      ['readyState', 'status', 'statusText', 'responseText', 'response'].forEach(function (name) { delete xhr[name]; });
      localResponses.delete(xhr);
    }
    var open = XMLHttpRequest.prototype.open;
    var send = XMLHttpRequest.prototype.send;
    var header = XMLHttpRequest.prototype.setRequestHeader;
    var abort = XMLHttpRequest.prototype.abort;
    XMLHttpRequest.prototype.open = function (method, url) {
      // Remove a prior local response before reusing this native XHR instance.
      clearLocalResponse(this);
      var info = target(url);
      info.method = String(method).toUpperCase();
      targets.set(this, info);
      var args = Array.prototype.slice.call(arguments);
      if (info.search) {
        info.action = captureSearch(info, info.method);
        args[1] = searchURL(info, info.action);
      }
      try { return open.apply(this, args); }
      catch (error) { targets.delete(this); throw error; }
    };
    XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
      var info = targets.get(this);
      if (info && ((info.key && /^x-user-token$/i.test(name)) || ((info.search || info.insights) && optionalHeader(name)))) return;
      if (info && credentialHeader(name)) info.hasOtherCredentials = true;
      return header.call(this, name, value);
    };
    XMLHttpRequest.prototype.abort = function () {
      targets.delete(this);
      clearLocalResponse(this);
      return abort.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function (data) {
      var info = targets.get(this);
      if (info && info.search) {
        var action = !info.hasOtherCredentials && currentSearch(info.action) ? info.action : undefined;
        var admitted = [];
        if (info.action && (data == null || data === '')) {
          // open() omitted deny flags for a possible native POST body.
          // A bodyless request on that path cannot safely reach Algolia.
          throw new TypeError('Missing Algolia search body');
        }
        var sanitized = body(data, action, admitted);
        if (admitted.some(Boolean)) {
          var search = this;
          function loadResults() {
            if (search.readyState !== 4 && targets.get(search) === info) return;
            search.removeEventListener('readystatechange', loadResults);
            if (targets.get(search) === info && search.status >= 200 && search.status < 300) {
              try {
                remember(action, admitted, search.responseType === 'json' ? search.response : JSON.parse(search.responseText));
              } catch (_) { /* Results still go to Fern. */ }
            }
          }
          search.addEventListener('readystatechange', loadResults);
        }
        return send.call(this, sanitized);
      }
      if (!info || !info.insights) return send.call(this, data);
      var event = !info.hasOtherCredentials && info.method === 'POST' && insights(info, data, selection);
      if (event) return send.call(this, event);
      var xhr = this;
      // The SDK's XHR sender requires readyState=4, HTTP 200, and JSON success.
      // Settle asynchronously without invoking native send or a retrying error.
      setTimeout(function () {
        if (targets.get(xhr) !== info) return;
        localResponses.add(xhr);
        Object.defineProperties(xhr, {
          readyState: { configurable: true, value: 4 }, status: { configurable: true, value: 200 },
          statusText: { configurable: true, value: 'OK' },
          responseText: { configurable: true, value: success },
          response: { configurable: true, value: xhr.responseType === 'json' ? JSON.parse(success) : success }
        });
        ['readystatechange', 'load', 'loadend'].forEach(function (name) {
          if (targets.get(xhr) === info) xhr.dispatchEvent(new Event(name));
        });
      }, 0);
    };
  }
  // Only audited optional keys: do not disturb Algolia's necessary host cache.
  var remove;
  function clearStorage(names) {
    if (!remove) return;
    ['localStorage', 'sessionStorage'].forEach(function (name) {
      try { (names || keys).forEach(function (key) { remove.call(window[name], key); }); } catch (_) { /* Storage may be unavailable. */ }
    });
  }
  function cacheEntry(key, value, write) {
    try {
      var decoded = JSON.parse(value);
      if (key === 'algolia-user-token') return anonymousToken(decoded);
      var entries = Object.entries(decoded);
      return (!write || selection) && entries.length > 0 && entries.length <= 1000 && entries.every(function (entry) {
        var id = entry[0];
        var record = entry[1];
        var result = knownResult(record && record[0]);
        var hit = result && result.hits.get(id.slice(indexName.length + 1));
        return id.startsWith(indexName + '_') && Array.isArray(record) && record.length === 2
          && Number.isSafeInteger(record[1]) && hit
          && (!write || hit.path === selection.path && result.query === selection.input.value);
      });
    } catch (_) { return false; }
  }
  if (typeof Storage !== 'undefined') {
    var get = Storage.prototype.getItem;
    var set = Storage.prototype.setItem;
    remove = Storage.prototype.removeItem;
    clearStorage();
    Storage.prototype.getItem = function (key) {
      key = String(key);
      if (!keys.includes(key)) return get.apply(this, arguments);
      if (!consent()) return null;
      var value = get.apply(this, arguments);
      return cacheEntry(key, value, false) ? value : null;
    };
    Storage.prototype.setItem = function (key, value) {
      key = String(key);
      if (keys.includes(key) && (!consent() || !cacheEntry(key, value, true))) return;
      var result = set.apply(this, arguments);
      if (key === osanoConsentKey && grant && this === window.localStorage) consentRecordWritten(0, String(value));
      return result;
    };
  }
  if (typeof Document !== 'undefined') {
    var cookie = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie');
    if (cookie && cookie.get && cookie.set && cookie.configurable) {
      // Remove the known cookie at the current and ancestor domain scopes.
      var domains = window.location.hostname.split('.');
      try {
        cookie.set.call(document, '_ALGOLIA=; Max-Age=0; Path=/');
        while (domains.length > 1) {
          cookie.set.call(document, '_ALGOLIA=; Max-Age=0; Path=/; Domain=' + domains.join('.'));
          domains.shift();
        }
      } catch (_) { /* Cookies may be unavailable. */ }
      Object.defineProperty(Document.prototype, 'cookie', {
        configurable: true, enumerable: cookie.enumerable,
        get: function () { return cookie.get.call(this).split(';').filter(function (part) { return !/^\s*_ALGOLIA=/.test(part); }).join(';'); },
        set: function (value) {
          var entry = String(value).split(';', 1)[0].trim();
          if (entry.startsWith('_ALGOLIA=')) return;
          cookie.set.call(this, value);
          if (grant && this === document && entry.startsWith(osanoConsentKey + '=')) {
            try {
              var current = savedOsanoCookie();
              if (current === entry || (current === undefined && entry === osanoConsentKey + '=')) {
                consentRecordWritten(1, current);
              }
            } catch (_) { /* The next dispatch checks the original record. */ }
          }
        }
      });
    }
  }
  localConsentSync();
})();
