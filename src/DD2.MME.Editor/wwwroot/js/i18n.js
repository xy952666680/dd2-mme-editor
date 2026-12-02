/* 轻量 i18n：data-i18n / data-i18n-title / data-i18n-ph，key 支持 a.b.c */
(function (global) {
  const DICT = {};
  let lang = 'zh-CN';
  const FALLBACK = 'en';

  function get(dict, key) {
    return key.split('.').reduce((o, k) => (o && o[k] != null ? o[k] : undefined), dict);
  }

  const I18N = {
    get lang() { return lang; },
    async load(code) {
      try {
        const r = await fetch('i18n/' + code + '.json?v=' + Date.now(), { cache: 'no-store' });
        if (!r.ok) throw new Error('http ' + r.status);
        DICT[code] = await r.json();
      } catch (e) {
        if (!DICT[code]) DICT[code] = {};
      }
      lang = code;
      document.documentElement.lang = code;
      return code;
    },
    t(key, vars) {
      let s = get(DICT[lang], key);
      if (s == null) s = get(DICT[FALLBACK], key);
      if (s == null) return key;
      if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m));
      return s;
    },
    apply(root) {
      const scope = root || document;
      scope.querySelectorAll('[data-i18n]').forEach(el => {
        el.textContent = I18N.t(el.getAttribute('data-i18n'));
      });
      scope.querySelectorAll('[data-i18n-title]').forEach(el => {
        el.title = I18N.t(el.getAttribute('data-i18n-title'));
      });
      scope.querySelectorAll('[data-i18n-ph]').forEach(el => {
        el.placeholder = I18N.t(el.getAttribute('data-i18n-ph'));
      });
      document.title = I18N.t('app.title');
    },
  };

  global.I18N = I18N;
})(window);
