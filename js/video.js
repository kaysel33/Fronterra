// Видео «Изменения на карте за сутки»: кадры рисуются на скрытой карте MapLibre и кодируются в MP4
(() => {
    const W = 1280, H = 720, FPS = 30;
    const VIEW_W = 854, VIEW_H = 480;          // размер скрытой карты, кадр = ×1.5
    const S = W / VIEW_W;
    const OVERVIEW = { center: [35.8, 48.4], zoom: 5.45 };
    // Тайминги из образца, секунды
    const INTRO = 2.3, STAY = 3.9, MORPH_FROM = 1.1, MORPH_TO = 2.9, BADGE_FROM = 1.4, BADGE_TO = 3.7;
    const STEPS = 36;                           // кадров расширения зоны
    const NAMES = { '#bdbdbd': 'Серая зона', '#0f9d58': 'Освобождено', '#a52714': 'Оккупировано', '#0288d1': 'Изменение', null: 'Снята отметка' };

    const clamp = v => Math.max(0, Math.min(1, v));
    const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const fc = list => turf.featureCollection(list.filter(Boolean));
    const union = list => { list = list.filter(Boolean); return list.length > 1 ? turf.union(fc(list)) : list[0] || null; };
    const minus = (a, b) => !a ? null : !b ? a : turf.difference(fc([a, b]));
    const cross = (a, b) => !a || !b ? null : turf.intersect(fc([a, b]));
    const paint = (f, color) => f && { type: 'Feature', geometry: f.geometry, properties: { color } };
    const pause = () => new Promise(r => setTimeout(r));

    // KMZ → непересекающиеся зоны, сгруппированные по цвету заливки
    async function loadZones(file) {
        const res = await fetch('js/' + encodeURIComponent(file), { cache: 'no-store' });
        if (!res.ok) throw new Error('Не найден файл ' + file);
        const zip = await JSZip.loadAsync(await res.arrayBuffer());
        const text = await zip.file(/\.kml$/i)[0].async('string');
        const xml = new DOMParser().parseFromString(text, 'text/xml');
        xml.querySelectorAll('ExtendedData').forEach(e => e.remove());

        const groups = new Map();
        toGeoJSON.kml(xml).features.forEach(f => {
            if (!f.geometry) return;
            turf.flattenEach(f, part => {
                if (part.geometry.type !== 'Polygon') return;
                const color = (f.properties.fill || '#ffcc33').toLowerCase();
                if (!groups.has(color)) groups.set(color, []);
                groups.get(color).push(turf.truncate(part, { precision: 6, coordinates: 2 }));
            });
        });

        // верхние зоны вырезаем из нижних, чтобы полупрозрачные цвета не смешивались
        const zones = new Map();
        let above = null;
        for (const [color, list] of [...groups].reverse()) {
            const whole = union(list);
            const visible = minus(whole, above);
            if (visible) zones.set(color, visible);
            above = union([above, whole]);
        }
        return zones;
    }

    // Куски без тонких полосок (погрешность обводки)
    function clean(geometry) {
        const parts = [];
        if (geometry) turf.flattenEach(geometry, part => {
            const shrunk = turf.buffer(part, -0.03, { units: 'kilometers' });
            if (!shrunk || !shrunk.geometry.coordinates.length) return;
            const result = cross(part, turf.buffer(shrunk, 0.03, { units: 'kilometers' }));
            if (result && turf.area(result) >= 5000) parts.push(result);
        });
        return parts;
    }

    function findChanges(before, after) {
        const pieces = [];
        for (const [color, zone] of after)
            clean(minus(zone, before.get(color))).forEach(geo => pieces.push({ color, geo }));

        const allAfter = union([...after.values()]);
        for (const zone of before.values())
            clean(minus(zone, allAfter)).forEach(geo => pieces.push({ color: null, geo }));

        // соседние (ближе ~3 км) куски одного цвета — одно изменение
        const changes = [];
        pieces.forEach(p => {
            const near = turf.buffer(p.geo, 1.5, { units: 'kilometers' });
            const found = changes.find(c => c.color === p.color && !turf.booleanDisjoint(c.near, near));
            if (found) {
                found.geo = union([found.geo, p.geo]);
                found.near = union([found.near, near]);
            } else changes.push({ color: p.color, geo: p.geo, near });
        });
        return changes;
    }

    // Порядок облёта: начинаем с крупнейшего, дальше к ближайшему
    function route(changes) {
        const left = [...changes].sort((a, b) => turf.area(b.geo) - turf.area(a.geo));
        const path = left.splice(0, 1);
        while (left.length) {
            const from = turf.center(path[path.length - 1].geo);
            left.sort((a, b) => turf.distance(from, turf.center(a.geo)) - turf.distance(from, turf.center(b.geo)));
            path.push(left.shift());
        }
        return path;
    }

    // Кадры «наползания» новой зоны от старой границы
    async function prepare(change, before) {
        const box = turf.bbox(change.geo);
        const area = turf.bboxPolygon([box[0] - .08, box[1] - .06, box[2] + .08, box[3] + .06]);
        const old = [...before].map(([color, zone]) => ({ color, geo: cross(change.geo, zone) })).filter(o => o.geo);

        let seed = change.color
            ? cross(before.get(change.color), area)
            : minus(area, union([...before.values()]));
        const km = { units: 'kilometers' };
        // зона появилась не у границы — растёт из своего центра
        if (!seed || turf.booleanDisjoint(turf.buffer(seed, .2, km), change.geo))
            seed = turf.circle(turf.pointOnFeature(change.geo), .05, km);

        let max = .1;
        while (max < 60 && minus(change.geo, turf.buffer(seed, max, km))) max *= 1.35;

        const frame = front => fc([
            ...old.map(o => paint(minus(o.geo, front), o.color)),
            change.color && front ? paint(front, change.color) : null
        ]);
        const frames = [frame(null)];
        for (let i = 1; i < STEPS; i++) {
            frames.push(frame(cross(change.geo, turf.buffer(seed, max * i / STEPS, km))));
            await pause();
        }
        frames.push(frame(change.geo));
        change.frames = frames;
        change.point = turf.center(change.geo).geometry.coordinates;
        change.km2 = turf.area(change.geo) / 1e6;
    }

    // Плавный перелёт с отдалением (алгоритм van Wijk–Nuij, как flyTo)
    function flight(a, b) {
        const merc = ([lng, lat]) => {
            const m = maplibregl.MercatorCoordinate.fromLngLat([lng, lat]);
            return [m.x, m.y];
        };
        const p0 = merc(a.center), p1 = merc(b.center);
        const w0 = VIEW_W / (512 * 2 ** a.zoom), w1 = VIEW_W / (512 * 2 ** b.zoom);
        const dx = p1[0] - p0[0], dy = p1[1] - p0[1], u1 = Math.hypot(dx, dy), rho = 1.3;
        let length, at;
        if (u1 < 1e-9) {
            length = Math.abs(Math.log(w1 / w0)) / rho;
            at = s => [0, w0 * Math.pow(w1 / w0, length ? s / length : 1)];
        } else {
            const r = i => {
                const k = (w1 * w1 - w0 * w0 + (i ? -1 : 1) * rho ** 4 * u1 * u1) / (2 * (i ? w1 : w0) * rho * rho * u1);
                return Math.log(Math.sqrt(k * k + 1) - k);
            };
            const r0 = r(0);
            length = (r(1) - r0) / rho;
            at = s => [
                w0 * (Math.cosh(r0) * Math.tanh(rho * s + r0) - Math.sinh(r0)) / (rho * rho * u1),
                w0 * Math.cosh(r0) / Math.cosh(rho * s + r0)
            ];
        }
        return {
            duration: Math.max(2, Math.min(3.6, length * .75)),
            camera(t) {
                if (t >= 1) return b;
                const [u, w] = at(ease(clamp(t)) * length);
                const c = new maplibregl.MercatorCoordinate(p0[0] + dx * u, p0[1] + dy * u).toLngLat();
                return { center: [c.lng, c.lat], zoom: Math.log2(VIEW_W / (512 * w)) };
            }
        };
    }

    function style() {
        const line = (id, layer, filter, color, width, extra = {}) =>
            ({ id, type: 'line', source: 'omt', 'source-layer': layer, filter, paint: { 'line-color': color, 'line-width': width }, ...extra });
        const label = (id, classes, minzoom, size) => ({
            id, type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom,
            filter: ['match', ['get', 'class'], classes, true, false],
            layout: { 'text-field': ['coalesce', ['get', 'name:ru'], ['get', 'name']], 'text-font': ['Roboto Regular'], 'text-size': size, 'symbol-sort-key': ['coalesce', ['get', 'rank'], 99] },
            paint: { 'text-color': '#fff', 'text-halo-color': 'rgba(0,0,0,.85)', 'text-halo-width': 1 }
        });
        const fill = id => ({ id, type: 'fill', source: id, paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0, 'fill-antialias': false } });
        const empty = { type: 'geojson', data: fc([]), tolerance: .1 };
        return {
            version: 8,   // без "glyphs": текст рисуется веб-шрифтом страницы
            sources: {
                sat: { type: 'raster', tileSize: 256, maxzoom: 18, tiles: ['https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'] },
                omt: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
                zones: empty, changes: empty
            },
            layers: [
                { id: 'sat', type: 'raster', source: 'sat', paint: { 'raster-brightness-max': .72, 'raster-saturation': -.25, 'raster-fade-duration': 0 } },
                fill('zones'), fill('changes'),
                line('river', 'waterway', ['==', ['get', 'class'], 'river'], 'rgba(140,190,230,.6)', 1.4, { minzoom: 8 }),
                line('road', 'transportation', ['match', ['get', 'class'], ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'], true, false], 'rgba(255,255,255,.45)', ['interpolate', ['linear'], ['zoom'], 7, .4, 12, 2], { minzoom: 7 }),
                line('region', 'boundary', ['all', ['==', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]], 'rgba(255,255,255,.3)', 1),
                line('border', 'boundary', ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]], 'rgba(170,190,255,.75)', 2.5),
                label('village', ['village', 'hamlet'], 9.5, 11),
                label('town', ['town'], 8, 12),
                label('city', ['city'], 3, 13)
            ]
        };
    }

    const settle = map => new Promise(resolve => {
        const done = () => { clearTimeout(timer); map.off('idle', done); resolve(); };
        const timer = setTimeout(done, 10000);
        map.on('idle', done);
        map.triggerRepaint();
    });

    function card(ctx, x, y, w, h, alpha) {
        ctx.globalAlpha = alpha;
        ctx.fillStyle = 'rgba(16,19,25,.9)';
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, 6 * S);
        ctx.fill();
    }

    function overlay(ctx, map, t, changes, title, active) {
        const font = (weight, size) => ctx.font = `${weight} ${size * S}px Inter, sans-serif`;
        ctx.textBaseline = 'middle';

        // заголовок
        const a = clamp(t / .35) * clamp((3.6 - t) / .35);
        if (a > 0) {
            const text = 'Изменения на карте за сутки';
            font(600, 16);
            card(ctx, 25 * S, 22 * S, ctx.measureText(text).width + 18 * S, 42 * S, a);
            ctx.fillStyle = '#fff';
            ctx.fillText(text, 34 * S, 49 * S);
            font(400, 10);
            ctx.fillStyle = '#aab0bb';
            ctx.fillText(title, 34 * S, 32 * S);
        }

        // кольца на местах изменений
        changes.forEach((c, i) => {
            const k = (t - .6 - i * .15) / .5;
            const fade = clamp((2.3 - t) / .25);
            if (k <= 0 || !fade) return;
            const p = map.project(c.point);
            ctx.strokeStyle = '#fff';
            ctx.lineWidth = 1.4 * S;
            for (const [radius, alpha] of [[7 + 14 * (1 - ease(clamp(k))), 1], [7 + 12 * clamp(k - .4), 1 - clamp(k - .4)]]) {
                ctx.globalAlpha = clamp(k * 2) * fade * alpha * .9;
                ctx.beginPath();
                ctx.arc(p.x * S, p.y * S, radius * S, 0, 7);
                ctx.stroke();
            }
        });

        // плашка «тип зоны — площадь»
        if (active) {
            const alpha = clamp((active.local - BADGE_FROM) / .3) * clamp((BADGE_TO - active.local) / .3);
            if (alpha > 0) {
                const name = NAMES[active.change.color] || 'Изменение';
                const km2 = active.change.km2.toFixed(2).replace('.', ',') + ' км²';
                font(400, 12); const nameW = ctx.measureText(name).width;
                font(600, 12); const areaW = ctx.measureText(km2).width;
                const w = nameW + areaW + 44 * S, x = W - w - 25 * S, y = H - 50 * S;
                card(ctx, x, y, w, 28 * S, alpha);
                ctx.fillStyle = active.change.color || '#777';
                ctx.fillRect(x + 9 * S, y + 10 * S, 8 * S, 8 * S);
                ctx.fillStyle = '#fff';
                font(600, 12); ctx.fillText(km2, x + w - areaW - 9 * S, y + 15 * S);
                font(400, 12); ctx.fillStyle = '#cfd3da'; ctx.fillText(name, x + 23 * S, y + 15 * S);
            }
        }
        ctx.globalAlpha = 1;
    }

    async function createEncoder() {
        if (!window.VideoEncoder || !window.Mp4Muxer) throw new Error('Браузер не умеет создавать видео. Откройте сайт в свежем Chrome или Edge.');
        const base = { width: W, height: H, framerate: FPS, bitrate: 8e6 };
        for (const [codec, muxed] of [['avc1.64001f', 'avc'], ['vp09.00.31.08', 'vp9']]) {
            const config = { ...base, codec };
            if (!(await VideoEncoder.isConfigSupported(config)).supported) continue;
            const muxer = new Mp4Muxer.Muxer({ target: new Mp4Muxer.ArrayBufferTarget(), video: { codec: muxed, width: W, height: H }, fastStart: 'in-memory' });
            let error = null;
            const encoder = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: e => error = e });
            encoder.configure(config);
            let count = 0;
            return {
                async add(canvas) {
                    if (error) throw error;
                    const frame = new VideoFrame(canvas, { timestamp: Math.round(count * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
                    encoder.encode(frame, { keyFrame: count++ % (FPS * 2) === 0 });
                    frame.close();
                    while (encoder.encodeQueueSize > 8) await pause();
                },
                async finish() {
                    await encoder.flush();
                    if (error) throw error;
                    muxer.finalize();
                    return new Blob([muxer.target.buffer], { type: 'video/mp4' });
                },
                close() { if (encoder.state !== 'closed') encoder.close(); }
            };
        }
        throw new Error('Браузер не поддерживает кодирование видео.');
    }

    async function render(previous, current, ui) {
        const stop = () => { if (ui.cancelled) throw new Error('cancelled'); };
        const label = file => file.replace(/\.kmz$/i, '');

        ui.status('Ищу изменения…');
        const [before, after] = await Promise.all([loadZones(previous), loadZones(current)]);
        await pause();
        const changes = route(findChanges(before, after));
        if (!changes.length) throw new Error('Изменений между ' + label(previous) + ' и ' + label(current) + ' нет.');
        for (const [i, change] of changes.entries()) {
            stop();
            ui.status(`Готовлю изменение ${i + 1} из ${changes.length}…`);
            await prepare(change, before);
        }

        // всё, что не менялось
        const changed = union(changes.map(c => c.geo));
        const still = fc([...before].map(([color, zone]) => paint(minus(zone, changed), color)));

        await Promise.all(['400 16px Roboto', '400 16px Inter', '600 16px Inter'].map(f => document.fonts.load(f, 'АаAa').catch(() => {})));

        const holder = document.createElement('div');
        holder.style.cssText = `position:fixed;left:-10000px;top:0;width:${VIEW_W}px;height:${VIEW_H}px`;
        document.body.appendChild(holder);
        let map, encoder;
        try {
            map = new maplibregl.Map({
                container: holder, style: style(), ...OVERVIEW, interactive: false, attributionControl: false,
                fadeDuration: 0, pixelRatio: S, canvasContextAttributes: { preserveDrawingBuffer: true }
            });
            await new Promise((resolve, reject) => {
                map.once('load', resolve);
                setTimeout(() => reject(new Error('Карта для видео не загрузилась. Проверьте интернет.')), 30000);
            });

            // общий план; если изменения за кадром — отдаляемся
            let overview = OVERVIEW;
            const view = map.getBounds();
            if (!changes.every(c => view.contains(c.point))) {
                const bounds = new maplibregl.LngLatBounds();
                changes.forEach(c => bounds.extend(c.point));
                const fit = map.cameraForBounds(bounds, { padding: 60, maxZoom: OVERVIEW.zoom });
                overview = { center: fit.center.toArray(), zoom: fit.zoom };
            }

            // расписание
            let time = INTRO, from = overview;
            const plan = changes.map(change => {
                const [w, s, e, n] = turf.bbox(change.geo);
                const fit = map.cameraForBounds([[w, s], [e, n]], { padding: 110 });
                const to = { center: change.point, zoom: Math.max(9.5, Math.min(12, fit.zoom)) };
                const fly = flight(from, to);
                const step = { change, fly, start: time, arrive: time + fly.duration };
                time = step.arrive + STAY;
                from = to;
                return step;
            });

            const canvas = ui.canvas;
            canvas.width = W;
            canvas.height = H;
            const ctx = canvas.getContext('2d');
            encoder = await createEncoder();
            map.getSource('zones').setData(still);

            let shown = '';
            const total = Math.round(time * FPS);
            for (let n = 0; n < total; n++) {
                stop();
                const t = n / FPS;
                const step = [...plan].reverse().find(p => t >= p.start);
                const active = step && t >= step.arrive ? { change: step.change, local: t - step.arrive } : null;

                map.jumpTo(!step ? overview : step.fly.camera((t - step.start) / step.fly.duration));

                const index = plan.map(p => Math.round(ease(clamp((t - p.arrive - MORPH_FROM) / (MORPH_TO - MORPH_FROM))) * STEPS));
                if (index.join() !== shown) {
                    shown = index.join();
                    map.getSource('changes').setData(fc(plan.flatMap((p, i) => p.change.frames[index[i]].features)));
                }
                const opacity = .42 * clamp(t / .5);
                map.setPaintProperty('zones', 'fill-opacity', opacity);
                map.setPaintProperty('changes', 'fill-opacity', opacity);

                await settle(map);
                ctx.drawImage(map.getCanvas(), 0, 0, W, H);
                overlay(ctx, map, t, changes, period(label(previous), label(current)), active);
                ctx.textAlign = 'left';
                ctx.font = `400 ${8 * S}px Inter, sans-serif`;
                ctx.fillStyle = 'rgba(255,255,255,.6)';
                ctx.fillText('© Esri · OpenFreeMap · OpenStreetMap', 8 * S, H - 9 * S);
                await encoder.add(canvas);
                ui.status(`Создаю видео: ${Math.round((n + 1) / total * 100)}%`);
            }
            ui.status('Сохраняю…');
            return await encoder.finish();
        } finally {
            encoder?.close();
            map?.remove();
            holder.remove();
        }
    }

    // «23–24.12.2026», «31.12.2026 – 01.01.2027»
    function period(a, b) {
        return a.slice(2) === b.slice(2) ? a.slice(0, 2) + '–' + b : a + ' – ' + b;
    }

    const $ = id => document.getElementById(id);
    let job = null, url = null;

    function close() {
        if (job) job.cancelled = true;
        job = null;
        $('videoModal').hidden = true;
        $('videoPlayer').removeAttribute('src');
        if (url) URL.revokeObjectURL(url);
        url = null;
    }

    async function start() {
        close();
        const ui = job = { cancelled: false, canvas: $('videoCanvas'), status: text => $('videoStatus').textContent = text };
        ui.canvas.getContext('2d').clearRect(0, 0, ui.canvas.width, ui.canvas.height);
        $('videoModal').hidden = false;
        ui.canvas.hidden = false;
        $('videoPlayer').hidden = $('videoDownload').hidden = true;

        try {
            const key = f => f.replace(/\.kmz$/i, '').split('.').reverse().join('');
            const files = (await (await fetch('js/index.json', { cache: 'no-cache' })).json()).sort((a, b) => key(a).localeCompare(key(b)));
            // выбранная в календаре дата (по умолчанию последняя) против предыдущей
            const index = files.findIndex(f => f.replace(/\.kmz$/i, '') === $('dateText').textContent);
            if (index < 1) throw new Error('Для этой даты нет предыдущей — сравнивать не с чем.');

            const blob = await render(files[index - 1], files[index], ui);
            if (ui.cancelled) return;

            url = URL.createObjectURL(blob);
            const name = 'izmeneniya_' + files[index].replace(/\.kmz$/i, '') + '.mp4';
            const link = $('videoDownload');
            link.href = url;
            link.download = name;
            link.hidden = false;
            ui.canvas.hidden = true;
            const player = $('videoPlayer');
            player.hidden = false;
            player.src = url;
            player.play().catch(() => {});
            link.click();   // скачивается само
            ui.status('Готово: ' + name);
        } catch (e) {
            if (ui.cancelled) return;
            console.error('Видео:', e);
            ui.status(e.message);
        }
    }

    $('videoButton').onclick = start;
    $('videoClose').onclick = close;
})();
