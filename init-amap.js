(function () {
    if (!window.__AMAP_KEY__) {
        window.__AMAP_KEY__ = 'ca544fecfb222fa00fb4219fbbebae1f';
    }
    const AMAP_KEY_CACHE = 'amap-key-cache';
    const CACHE_TTL = 1000 * 60 * 60 * 24; // 24 hours
    let amapLoadPromise = null;
    let amapLoadResolver = null;

    const setStatus = (message) => {
        const statusEl = document.getElementById('map-status');
        if (statusEl) {
            statusEl.textContent = message;
        }
    };

    const getCachedKey = () => {
        try {
            const cached = localStorage.getItem(AMAP_KEY_CACHE);
            if (!cached) return '';
            const parsed = JSON.parse(cached);
            if (parsed?.key && parsed?.ts && Date.now() - parsed.ts < CACHE_TTL) {
                return parsed.key;
            }
        } catch (err) {
            console.warn('读取缓存的高德地图密钥失败', err);
        }
        return '';
    };

    const cacheKey = (key) => {
        if (!key) return;
        try {
            localStorage.setItem(AMAP_KEY_CACHE, JSON.stringify({ key, ts: Date.now() }));
        } catch (err) {
            console.warn('缓存高德地图密钥失败', err);
        }
    };

    const resolveAmapKey = () => {
        const cached = getCachedKey();
        if (cached) return Promise.resolve(cached);

        if (window.__AMAP_KEY__) {
            cacheKey(window.__AMAP_KEY__);
            return Promise.resolve(window.__AMAP_KEY__);
        }
        return fetch('/api/config')
            .then(res => res.ok ? res.json() : Promise.reject(new Error('配置响应异常')))
            .then(cfg => {
                if (cfg && cfg.amapKey) {
                    cacheKey(cfg.amapKey);
                    return cfg.amapKey;
                }
                return '';
            })
            .catch(err => {
                console.error('获取高德地图密钥失败', err);
                return '';
            });
    };

    const injectScript = (key) => {
        if (!key) {
            console.error('未提供高德地图密钥，无法加载地图');
            setStatus('API密钥缺失，无法加载地图');
            return Promise.reject(new Error('缺少高德地图密钥'));
        }
        if (window.AMap) {
            return Promise.resolve(true);
        }
        const existingScript = document.querySelector('script[data-amap-sdk]');
        if (existingScript) {
            return amapLoadPromise || Promise.resolve(true);
        }

        if (window.performanceMonitor) {
            window.performanceMonitor.start('地图API加载');
        }

        amapLoadPromise = new Promise((resolve, reject) => {
            amapLoadResolver = resolve;
            const script = document.createElement('script');
            script.type = 'text/javascript';
            script.dataset.amapSdk = 'true';
            script.src = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(key)}&plugin=AMap.Scale,AMap.ToolBar,AMap.Marker,AMap.InfoWindow,AMap.Polyline,AMap.Icon&callback=initAMap`;
            script.defer = true;
            script.onerror = function () {
                console.error('高德地图API加载失败');
                setStatus('API加载失败');
                amapLoadPromise = null;
                reject(new Error('地图API加载失败'));
            };
            document.head.appendChild(script);
        });

        return amapLoadPromise;
    };

    // 动态加载高德地图API
    window.loadAmapApi = function () {
        if (window.AMap) {
            if (window.state) {
                window.state.apiLoaded = true;
            }
            return Promise.resolve(true);
        }
        if (amapLoadPromise) return amapLoadPromise;
        return resolveAmapKey().then(injectScript);
    };

    window.initAMap = function () {
        console.log('高德地图API加载成功');

        if (window.performanceMonitor) {
            window.performanceMonitor.end('地图API加载');
        }

        if (window.state) {
            window.state.apiLoaded = true;
        }

        window.dispatchEvent(new Event('amap-ready'));
        if (amapLoadResolver) {
            amapLoadResolver(true);
            amapLoadPromise = Promise.resolve(true);
        }
    };
})();
