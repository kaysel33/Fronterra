const ProgressLayer = (() => {
    const MIN_HALF_WIDTH_KM = 0.03;  // уже ~60 м считаем погрешностью обводки
    const MIN_AREA_M2 = 5000;

    let layer = null;
    let enabled = false;
    let calculationId = 0;
    let message = 'Расчёт ещё не выполнен (нужны две даты)';

    // Карта рисуется на canvas (preferCanvas), а он не умеет SVG-штриховку,
    // поэтому продвижения выводим отдельным SVG-слоем поверх карты
    const pane = map.createPane('progress');
    pane.style.zIndex = 450;
    pane.style.pointerEvents = 'none';
    const renderer = L.svg({ pane: 'progress' }).addTo(map);

    function makePattern(id, color) {
        const defs = L.SVG.create('defs');
        const pattern = L.SVG.create('pattern');
        const line = L.SVG.create('line');
        const set = (el, attrs) => Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));

        set(pattern, { id, width: 10, height: 10, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' });
        set(line, { x1: 5, y1: 0, x2: 5, y2: 10, stroke: color, 'stroke-width': 4 });

        pattern.appendChild(line);
        defs.appendChild(pattern);
        renderer._container.appendChild(defs);
        return 'url(#' + id + ')';
    }
    const red = { color: '#ff1a1a', fill: makePattern('hatch-red', '#ff1a1a') };

    const cache = new Map();

    // Все полигоны «Оккупация…» из KMZ, объединённые в одну геометрию
    async function loadOccupied(file) {
        if (cache.has(file)) return cache.get(file);

        const res = await fetch(new URL('./js/' + encodeURIComponent(file), document.baseURI), { cache: 'no-store' });
        if (!res.ok) throw new Error('Не удалось загрузить ' + file);

        const zip = await JSZip.loadAsync(await res.arrayBuffer());
        const kml = zip.file(/\.kml$/i)[0];
        if (!kml) throw new Error('В ' + file + ' нет KML');

        const xml = new DOMParser().parseFromString(await kml.async('string'), 'text/xml');
        xml.querySelectorAll('ExtendedData').forEach(e => e.remove());
        const data = toGeoJSON.kml(xml);

        const polygons = [];
        data.features.forEach(f => {
            const name = String(f.properties?.name || '').trim().toLowerCase();
            if (!name.startsWith('оккупация') || !f.geometry) return;
            turf.flattenEach(f, part => {
                if (part.geometry.type === 'Polygon') polygons.push(turf.truncate(part, { precision: 6, coordinates: 2 }));
            });
        });
        if (!polygons.length) throw new Error('В ' + file + ' нет полигонов «Оккупация»');

        const result = polygons.length === 1 ? polygons[0] : turf.union(turf.featureCollection(polygons));
        cache.set(file, result);
        return result;
    }

    // a минус b, без тонких полосок вдоль границы
    function subtract(a, b) {
        const diff = turf.difference(turf.featureCollection([a, b]));
        if (!diff) return null;

        const parts = [];
        turf.flattenEach(diff, part => {
            const opt = { units: 'kilometers' };
            const shrunk = turf.buffer(part, -MIN_HALF_WIDTH_KM, opt);
            if (!shrunk || !shrunk.geometry.coordinates.length) return;

            const grown = turf.buffer(shrunk, MIN_HALF_WIDTH_KM, opt);
            const clean = turf.intersect(turf.featureCollection([part, grown]));
            if (clean && turf.area(clean) >= MIN_AREA_M2) parts.push(clean);
        });
        return parts.length ? turf.featureCollection(parts) : null;
    }

    function hatch(data, look) {
        return L.geoJSON(data, {
            interactive: false,
            renderer,
            style: {
                fillColor: look.fill,
                fillOpacity: 1,
                color: look.color,
                weight: 1
            }
        });
    }

    function remove() {
        if (layer) map.removeLayer(layer);
        layer = null;
    }

    async function update(oldFile, newFile) {
        const id = ++calculationId;
        remove();
        message = 'Расчёт ещё идёт, подождите и нажмите снова';

        try {
            const [before, after] = await Promise.all([loadOccupied(oldFile), loadOccupied(newFile)]);
            if (id !== calculationId) return;

            const gained = subtract(after, before);

            layer = L.layerGroup();
            if (gained) layer.addLayer(hatch(gained, red));
            message = gained ? '' : 'Новых красных территорий между ' + oldFile + ' и ' + newFile + ' не найдено';
            if (enabled) layer.addTo(map);
        } catch (error) {
            console.error('Ошибка расчёта продвижений:', error);
            if (id === calculationId) message = 'Ошибка расчёта: ' + error.message;
        }
    }

    function clear() {
        calculationId++;
        remove();
    }

    function toggle() {
        enabled = !enabled;
        if (layer) enabled ? layer.addTo(map) : map.removeLayer(layer);

        if (enabled) {
            // приближаем карту к новым территориям или объясняем, почему их нет
            if (message) alert(message);
            else map.fitBounds(L.featureGroup(layer.getLayers()).getBounds(), { maxZoom: 14 });
        }
        return enabled;
    }

    return { update, toggle, clear };
})();

window.ProgressLayer = ProgressLayer;
